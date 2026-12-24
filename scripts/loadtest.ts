// Repeatable load run against a running Ranew instance that has DEMO_MODE=1, DEMO_PERSONA_LOGIN=1 and the seeded demo.
//
//   npx tsx scripts/loadtest.ts run    --base-url http://127.0.0.1:3100 --out .data/loadtest/<name> [options]
//   npx tsx scripts/loadtest.ts sample --duration 600 --out .data/loadtest/<name>      (memory sampler only)
//
// Defaults: 10 simulated visitors for 10 minutes. `--smoke` is a 2-visitor, 30-second pass to check the wiring.
// The mix is fixed by scripts/lib/loadstats.ts `buildSchedule` (same options → same steps):
//   • page loads (Home, cat list, one cat profile) per visitor on a timer
//   • GET /api/revision every 3 s per visitor — the interval the app's own client uses
//   • signed-in care saves, each with a fresh client request id
//   • photo uploads to POST /api/identify with a local fixture image: N one at a time, then a burst
//   • two moderators deciding the same verification request at the same moment
// Afterwards every acknowledged save is looked up again and the ids are reconciled.
//
// How it talks to the app (no browser needed, nothing added to the app):
//   • demo sign-in: the form's no-JavaScript path — a multipart POST carrying the hidden `$ACTION_ID_…` field
//   • care saves and reviews are server actions; they are called the way the app's own client calls them:
//     POST <page> with a `next-action: <id>` header and the arguments as a JSON array. The ids change with
//     every build, so they are read from the page's script chunks (or from --build-dir/.next).
// Written against the Next.js version installed here by reading its action handler; it has NOT been run
// against a live server by its author. If a release of Next changes that protocol, setup stops with a
// message that names the step.
//
// It only ever sends requests to --base-url. Memory figures describe the machine this tool runs on; they
// describe the server only when both are the same machine (use `sample` on the server otherwise).
// Exit status: 0 completed cleanly · 2 completed with errors or lost writes · 3 could not start.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_MIX, aggregateByRoute, applySetCookies, asActionResult, buildSchedule, checkTargets, cookieHeader, cpuBusyBetween, describeSchedule,
  estimateQueueWait, extractCatIds, extractPropIds, extractScriptUrls, findFormActionField, labelProcess, parseActionReply, parseMeminfo,
  parseServerReferenceManifest, parseServerReferences, reconcile, renderMarkdown, summarise, summariseHost,
  type HostSample, type LoadReport, type MixConfig, type Outcome, type ProcessGroupSample, type Sample, type Step, type Submission,
} from "./lib/loadstats";

class Stop extends Error {}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ───────────────────────── options ─────────────────────────

const HELP = `usage:
  tsx scripts/loadtest.ts run --base-url <url> --out <folder> [options]
  tsx scripts/loadtest.ts sample --out <folder> [--duration 600] [--sample-every 5]

options for run (defaults in brackets):
  --base-url <url>         target, also read from LOADTEST_BASE_URL
  --out <folder>           where loadtest.json and loadtest.md are written
  --visitors <n>           simulated visitors [10]
  --duration <seconds>     length of the timed phase [600]
  --smoke                  2 visitors, 30 s, 3 serial uploads, 1 review round
  --serial-uploads <n>     identify uploads sent one at a time before the timed phase [30]
  --burst-per-visitor <n>  identify uploads each visitor sends at the same moment [2]
  --review-rounds <n>      concurrent moderator review rounds [4]
  --page-every <seconds>   [8]    --poll-every <seconds> [3]    --save-every <seconds> [45]
  --personas <a,b,…>       demo accounts the visitors rotate through [aisha,ben,mei,chitra,devi]
  --moderators <a,b>       two demo moderators of the same neighbourhood [mei,devi]
  --requesters <a,b,…>     unverified demo members who ask for verification [chitra,ben]
  --photo <file>           JPEG to upload [assets/cats/known/ginger/ginger_01.jpg]
  --build-dir <folder>     read server action ids from <folder>/server/server-reference-manifest.json instead of the pages
  --map-path <path>        also fetch this static map file on every Home load, e.g. /map/yishun.json
                           (a .pmtiles path is fetched as a 16 KiB Range request and must answer 206)
  --timeout <seconds>      per request [60]
  --sample-every <seconds> memory sampling interval [5]; --no-sample turns it off
  --verify-db              reconcile saved rows by client request id using LOADTEST_DATABASE_URL (one read-only query).
                           It must be the admin connection (DATABASE_URL_ADMIN): the app's own role sees no rows
                           outside a signed-in member's session.`;

interface Options {
  mode: "run" | "sample";
  baseUrl: string | null;
  out: string | null;
  mix: MixConfig;
  serialUploads: number;
  personas: string[];
  moderators: string[];
  requesters: string[];
  photo: string;
  buildDir: string | null;
  mapPath: string | null;
  timeoutMs: number;
  sampleEverySeconds: number;
  sample: boolean;
  verifyDb: boolean;
}

function parseOptions(argv: string[]): Options {
  const o: Options = {
    mode: "run", baseUrl: process.env.LOADTEST_BASE_URL ?? null, out: null, mix: { ...DEFAULT_MIX }, serialUploads: 30,
    personas: ["aisha", "ben", "mei", "chitra", "devi"], moderators: ["mei", "devi"], requesters: ["chitra", "ben"],
    photo: path.join("assets", "cats", "known", "ginger", "ginger_01.jpg"), buildDir: null, mapPath: null, timeoutMs: 60_000,
    sampleEverySeconds: 5, sample: true, verifyDb: false,
  };
  const args = [...argv];
  if (args[0] === "run" || args[0] === "sample") o.mode = args.shift() as Options["mode"];
  const explicit = new Set<string>();
  let smoke = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const text = () => {
      const v = args[++i];
      if (v === undefined) throw new Stop(`${a} needs a value`);
      return v;
    };
    const number = (min: number) => {
      const n = Number(text());
      if (!Number.isFinite(n) || n < min) throw new Stop(`${a} must be a number of at least ${min}`);
      explicit.add(a);
      return n;
    };
    const list = () => text().split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (a === "--help" || a === "-h") throw new Stop(HELP);
    else if (a === "--base-url") o.baseUrl = text();
    else if (a === "--out") o.out = text();
    else if (a === "--visitors") o.mix.visitors = Math.floor(number(1));
    else if (a === "--duration") o.mix.durationSeconds = number(1);
    else if (a === "--smoke") smoke = true;
    else if (a === "--serial-uploads") o.serialUploads = Math.floor(number(0));
    else if (a === "--burst-per-visitor") o.mix.burstPerVisitor = Math.floor(number(0));
    else if (a === "--review-rounds") o.mix.reviewRounds = Math.floor(number(0));
    else if (a === "--page-every") o.mix.pageEverySeconds = number(0.5);
    else if (a === "--poll-every") o.mix.pollEverySeconds = number(0.5);
    else if (a === "--save-every") o.mix.saveEverySeconds = number(1);
    else if (a === "--personas") o.personas = list();
    else if (a === "--moderators") o.moderators = list();
    else if (a === "--requesters") o.requesters = list();
    else if (a === "--photo") o.photo = text();
    else if (a === "--build-dir") o.buildDir = text();
    else if (a === "--map-path") o.mapPath = text();
    else if (a === "--timeout") o.timeoutMs = number(1) * 1000;
    else if (a === "--sample-every") o.sampleEverySeconds = number(1);
    else if (a === "--no-sample") o.sample = false;
    else if (a === "--verify-db") o.verifyDb = true;
    else throw new Stop(`unknown option ${a}\n\n${HELP}`);
  }
  if (smoke) {
    if (!explicit.has("--visitors")) o.mix.visitors = 2;
    if (!explicit.has("--duration")) o.mix.durationSeconds = 30;
    if (!explicit.has("--serial-uploads")) o.serialUploads = 3;
    if (!explicit.has("--review-rounds")) o.mix.reviewRounds = 1;
  }
  if (!o.out) throw new Stop(`--out <folder> is required\n\n${HELP}`);
  if (o.mode === "run") {
    if (!o.baseUrl) throw new Stop("--base-url (or LOADTEST_BASE_URL) is required: this tool never guesses a target");
    let url: URL;
    try {
      url = new URL(o.baseUrl);
    } catch {
      throw new Stop(`--base-url "${o.baseUrl}" is not a URL`);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Stop("--base-url must be http or https");
    o.baseUrl = url.origin;
    if (o.personas.length === 0) throw new Stop("--personas needs at least one demo account");
    if (o.mapPath && !o.mapPath.startsWith("/")) throw new Stop("--map-path must start with /");
  }
  return o;
}

// ───────────────────────── host sampler ─────────────────────────

interface Sampler { stop: () => Promise<HostSample[]>; warnings: string[] }

function startSampler(everySeconds: number, startedMs: number): Sampler {
  const samples: HostSample[] = [];
  const warnings: string[] = [];
  const at = () => Math.round((Date.now() - startedMs) / 100) / 10;
  const group = (items: { label: string; rss: number }[]): ProcessGroupSample[] => {
    const m = new Map<string, ProcessGroupSample>();
    for (const it of items) {
      const g = m.get(it.label) ?? { label: it.label, processes: 0, rssBytes: 0 };
      g.processes++;
      g.rssBytes += it.rss;
      m.set(it.label, g);
    }
    return [...m.values()];
  };
  const self = new Set([process.pid, process.ppid]);

  if (process.platform === "linux") {
    let lastStat: string | null = null;
    const readText = (file: string) => {
      try {
        return readFileSync(file, "utf8");
      } catch {
        return null;
      }
    };
    const cgroupDirs = (): { unit: string; dir: string }[] => {
      const out: { unit: string; dir: string }[] = [];
      const visit = (dir: string, depth: number) => {
        let names: string[];
        try {
          names = readdirSync(dir);
        } catch {
          return;
        }
        for (const name of names) {
          if (!name.endsWith(".service") && !name.endsWith(".slice")) continue;
          const full = path.join(dir, name);
          if (/^(ranew-.*|caddy|postgresql@.*)\.service$/.test(name)) out.push({ unit: name, dir: full });
          else if (name.endsWith(".slice") && depth < 2) visit(full, depth + 1);
        }
      };
      visit("/sys/fs/cgroup/system.slice", 0);
      return out;
    };
    const units = cgroupDirs();
    const take = () => {
      const mem = parseMeminfo(readText("/proc/meminfo") ?? "");
      const stat = (readText("/proc/stat") ?? "").split("\n")[0] ?? "";
      const cpu = lastStat ? cpuBusyBetween(lastStat, stat) : null;
      lastStat = stat;
      const procs: { label: string; rss: number }[] = [];
      for (const pid of readdirSync("/proc").filter((n) => /^\d+$/.test(n))) {
        if (self.has(Number(pid))) continue;
        const comm = readText(`/proc/${pid}/comm`)?.trim();
        if (!comm || !/^(node|MainThread|postgres|caddy|next-server)/.test(comm)) continue;
        const cmdline = (readText(`/proc/${pid}/cmdline`) ?? "").replace(/\0/g, " ").trim();
        const label = labelProcess(comm, cmdline);
        const rss = /^VmRSS:\s+(\d+)\s+kB/m.exec(readText(`/proc/${pid}/status`) ?? "");
        if (label && rss) procs.push({ label, rss: Number(rss[1]) * 1024 });
      }
      const number = (text: string | null) => (text && /^\d+$/.test(text.trim()) ? Number(text.trim()) : null);
      samples.push({
        at: at(), ...mem, cpuBusyPercent: cpu, groups: group(procs),
        cgroups: units.map((u) => ({
          unit: u.unit, currentBytes: number(readText(path.join(u.dir, "memory.current"))), peakBytes: number(readText(path.join(u.dir, "memory.peak"))),
          oomKills: (() => { const m = /^oom_kill (\d+)/m.exec(readText(path.join(u.dir, "memory.events")) ?? ""); return m ? Number(m[1]) : null; })(),
        })),
      });
    };
    take();
    const timer = setInterval(() => { try { take(); } catch { /* a process vanished mid-read */ } }, everySeconds * 1000);
    return { warnings, stop: async () => { clearInterval(timer); try { take(); } catch { /* as above */ } return samples; } };
  }

  if (process.platform === "win32") {
    // One long-lived PowerShell prints a JSON line per interval. Command lines are used to label processes and are not kept.
    const script = [
      "$ErrorActionPreference='SilentlyContinue'",
      "while ($true) {",
      "  $os = Get-CimInstance Win32_OperatingSystem",
      "  $cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average",
      "  $p = @(Get-CimInstance Win32_Process -Filter \"Name='node.exe' OR Name='postgres.exe' OR Name='caddy.exe'\" | ForEach-Object { [pscustomobject]@{ id=[int]$_.ProcessId; n=[string]$_.Name; rss=[int64]$_.WorkingSetSize; c=[string]$_.CommandLine } })",
      "  [pscustomobject]@{ free=[int64]$os.FreePhysicalMemory*1024; total=[int64]$os.TotalVisibleMemorySize*1024; cpu=$cpu; procs=$p } | ConvertTo-Json -Compress -Depth 4",
      `  Start-Sleep -Seconds ${Math.max(1, Math.round(everySeconds))}`,
      "}",
    ].join("\n");
    let child: ChildProcess | null = null;
    try {
      child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    } catch (e) {
      warnings.push(`memory sampler could not start: ${(e as Error).message}`);
    }
    let buffer = "";
    child?.on("error", (e) => warnings.push(`memory sampler could not start: ${e.message}`));
    child?.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("{")) continue;
        try {
          const j = JSON.parse(line) as { free: number; total: number; cpu: number | null; procs: { id: number; n: string; rss: number; c: string | null }[] | null };
          const procs = (j.procs ?? []).filter((p) => !self.has(p.id)).flatMap((p) => {
            const label = labelProcess(p.n, p.c ?? "");
            return label ? [{ label, rss: p.rss }] : [];
          });
          samples.push({ at: at(), totalBytes: j.total, availableBytes: j.free, swapUsedBytes: null, cpuBusyPercent: typeof j.cpu === "number" ? j.cpu : null, groups: group(procs) });
        } catch {
          /* a partial line */
        }
      }
    });
    return { warnings, stop: async () => { child?.kill(); await sleep(50); return samples; } };
  }

  warnings.push(`memory sampling is not implemented for ${process.platform}; run \`sample\` on a Linux or Windows machine`);
  return { warnings, stop: async () => samples };
}

// ───────────────────────── HTTP ─────────────────────────

interface Session { label: string; persona: string; jar: Map<string, string>; catIds: string[] }

class Client {
  readonly samples: Sample[] = [];
  private readonly startedMs = Date.now();
  constructor(readonly base: string, private readonly timeoutMs: number) {}

  at(): number {
    return Math.round((Date.now() - this.startedMs) / 100) / 10;
  }

  record(route: string, ms: number, status: number, outcome: Outcome, note?: string): void {
    this.samples.push({ route, ms: Math.round(ms * 10) / 10, status, outcome, note, at: this.at() });
  }

  /** One request. Never throws: a failure comes back as status 0 with the reason in `error`. Cookies are kept per session. */
  async send(session: Session | null, method: string, pathname: string, init: { headers?: Record<string, string>; body?: BodyInit } = {}): Promise<{ status: number; text: string; ms: number; headers: Headers | null; error: string | null }> {
    const headers: Record<string, string> = { "user-agent": "ranew-loadtest", ...init.headers };
    if (session && session.jar.size) headers.cookie = cookieHeader(session.jar);
    if (method !== "GET") headers.origin = this.base; // the app refuses cookie-authenticated writes from other origins
    const started = performance.now();
    try {
      const res = await fetch(this.base + pathname, { method, headers, body: init.body, redirect: "manual", signal: AbortSignal.timeout(this.timeoutMs) });
      const text = await res.text();
      if (session) applySetCookies(session.jar, res.headers.getSetCookie());
      return { status: res.status, text, ms: performance.now() - started, headers: res.headers, error: null };
    } catch (e) {
      const err = e as Error & { cause?: { code?: string; message?: string } };
      const reason = err.name === "TimeoutError" || err.name === "AbortError" ? "timeout" : (err.cause?.code ?? err.cause?.message ?? err.message ?? "network_error");
      return { status: 0, text: "", ms: performance.now() - started, headers: null, error: String(reason).slice(0, 80) };
    }
  }

  /** Call a server action the way the app's own client does. */
  async action(session: Session, route: string, pagePath: string, actionId: string, args: unknown[]): Promise<{ result: ReturnType<typeof asActionResult>; ms: number; status: number; note: string | null }> {
    const r = await this.send(session, "POST", pagePath, {
      headers: { "next-action": actionId, accept: "text/x-component", "content-type": "text/plain;charset=UTF-8" },
      body: JSON.stringify(args),
    });
    if (r.status === 0) return { result: null, ms: r.ms, status: 0, note: r.error };
    if (r.status !== 200) return { result: null, ms: r.ms, status: r.status, note: r.headers?.get("x-nextjs-action-not-found") ? "action_id_not_recognised" : `status_${r.status}` };
    const reply = parseActionReply(r.text);
    if (reply.kind === "threw") return { result: null, ms: r.ms, status: 200, note: "action_threw" };
    const result = reply.kind === "result" ? asActionResult(reply.value) : null;
    return { result, ms: r.ms, status: 200, note: result ? null : `reply_not_understood (${route})` };
  }
}

// ───────────────────────── the run ─────────────────────────

async function run(o: Options): Promise<number> {
  const base = o.baseUrl!;
  const startedAt = new Date();
  const client = new Client(base, o.timeoutMs);
  const setup: LoadReport["setup"] = [];
  const warnings: string[] = [];
  const step = (name: string, ok: boolean, detail: string) => {
    setup.push({ step: name, ok, detail });
    console.log(`[loadtest] ${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
    if (!ok) throw new Stop(`${name}: ${detail}`);
  };

  if (!existsSync(o.photo)) throw new Stop(`photo ${o.photo} does not exist (use --photo)`);
  const photo = readFileSync(o.photo);
  const steps = buildSchedule(o.mix);

  // 1. reachable?
  const health = await client.send(null, "GET", "/api/health");
  if (health.status === 0) throw new Stop(`cannot reach ${base} (${health.error}). Nothing was run. Start the app first, or check --base-url.`);
  if (health.status !== 200) throw new Stop(`${base}/api/health answered ${health.status}, not 200. Nothing was run.`);
  step("health", true, `GET /api/health → 200 in ${Math.round(health.ms)} ms`);

  mkdirSync(o.out!, { recursive: true });
  const sampler = o.sample ? startSampler(o.sampleEverySeconds, startedAt.getTime()) : null;

  try {
    // 2. sign everyone in through the demo form's no-JavaScript path
    // The one-tap persona buttons live on /demo-accounts (only when DEMO_PERSONA_LOGIN=1); older builds had them on /sign-in.
    let signInPath = "";
    let signInHtml = "";
    const tried: string[] = [];
    for (const candidate of ["/demo-accounts", "/sign-in"]) {
      const page = await client.send(null, "GET", candidate);
      tried.push(`${candidate} answered ${page.status || page.error}`);
      if (page.text && findFormActionField(page.text, "persona", o.personas[0])) {
        signInPath = candidate;
        signInHtml = page.text;
        break;
      }
    }
    if (!signInPath) {
      throw new Stop(`no test-account button for "${o.personas[0]}" was found (${tried.join("; ")}). The target must run with DEMO_MODE=1 and `
        + "DEMO_PERSONA_LOGIN=1 and hold the seeded demo (npm run db:seed), and the buttons must still be plain forms posting to demoSignInAction.");
    }
    const signIn = async (label: string, persona: string): Promise<Session> => {
      const field = findFormActionField(signInHtml, "persona", persona);
      if (!field) throw new Stop(`${signInPath} has no test-account button for "${persona}"; check --personas, --moderators and --requesters against the seeded demo`);
      const session: Session = { label, persona, jar: new Map(), catIds: [] };
      const form = new FormData();
      form.set(field, "");
      form.set("persona", persona);
      const r = await client.send(session, "POST", signInPath, { body: form });
      client.record("POST test-account sign-in", r.ms, r.status, r.status >= 300 && r.status < 400 && session.jar.size > 0 ? "ok" : "error", r.error ?? undefined);
      if (!(r.status >= 300 && r.status < 400) || session.jar.size === 0) {
        throw new Stop(`demo sign-in as ${persona} answered ${r.status || r.error} and set ${session.jar.size} cookie(s); expected a redirect with a session cookie`);
      }
      return session;
    };
    const visitors: Session[] = [];
    for (let v = 0; v < o.mix.visitors; v++) visitors.push(await signIn(`visitor ${v}`, o.personas[v % o.personas.length]));
    const reviewEnabled = o.mix.reviewRounds > 0 && o.moderators.length >= 2 && o.requesters.length >= 1;
    const moderators = reviewEnabled ? [await signIn("moderator A", o.moderators[0]), await signIn("moderator B", o.moderators[1])] : [];
    const requesters = reviewEnabled ? await Promise.all(o.requesters.map((p, i) => signIn(`requester ${i}`, p))) : [];
    step("sign-in", true, `${visitors.length + moderators.length + requesters.length} demo sessions`);

    // 3. each visitor's cats (also proves the session works)
    for (const s of visitors) {
      const r = await client.send(s, "GET", "/cats");
      if (r.status !== 200) step("cat list", false, `GET /cats as ${s.persona} answered ${r.status || r.error}${r.headers?.get("location") ? ` → ${r.headers.get("location")}` : ""}`);
      s.catIds = extractCatIds(r.text);
      if (s.catIds.length === 0) step("cat list", false, `no cat links found on /cats for ${s.persona}; is the demo seeded?`);
    }
    step("cat list", true, `${visitors[0].catIds.length} cats for ${visitors[0].persona}`);

    // 4. server action ids for this build
    let actionIds: Record<string, string> = {};
    if (o.buildDir) {
      const file = path.join(o.buildDir, "server", "server-reference-manifest.json");
      if (!existsSync(file)) step("action ids", false, `--build-dir has no server/server-reference-manifest.json`);
      actionIds = parseServerReferenceManifest(readFileSync(file, "utf8"));
    } else {
      const pages: [Session, string][] = [[visitors[0], `/cats/${visitors[0].catIds[0]}/log`], [visitors[0], "/identify"]];
      if (reviewEnabled) pages.push([moderators[0], "/moderation"], [requesters[0], "/me/verification"]);
      const fetched = new Set<string>();
      for (const [session, pagePath] of pages) {
        const page = await client.send(session, "GET", pagePath);
        if (page.status !== 200) {
          warnings.push(`could not read ${pagePath} (${page.status || page.error}) while looking for action ids`);
          continue;
        }
        const urls = new Set(extractScriptUrls(page.text));
        for (const m of page.text.matchAll(/static\/chunks\/[A-Za-z0-9_.~/-]+\.js/g)) urls.add(`/_next/${m[0]}`);
        for (const url of urls) {
          const pathname = url.startsWith("http") ? new URL(url).pathname + new URL(url).search : url;
          if (!pathname.startsWith("/_next/") || fetched.has(pathname)) continue;
          fetched.add(pathname);
          const js = await client.send(null, "GET", pathname);
          if (js.status === 200) Object.assign(actionIds, parseServerReferences(js.text));
        }
      }
    }
    if (!actionIds.logCareAction) {
      step("action ids", false, "logCareAction was not found. Either the build no longer names it that, or the chunk format changed. "
        + "Pass --build-dir .next when the build folder is on this machine, or ask for a small JSON endpoint (see docs/deploy-oracle.md, Load test).");
    }
    const canReview = reviewEnabled && !!actionIds.decideVerificationAction && !!actionIds.requestVerificationAction;
    if (reviewEnabled && !canReview) warnings.push("verification actions were not found, so the concurrent review part of the mix did NOT run");
    step("action ids", true, `${Object.keys(actionIds).length} found${o.buildDir ? " in the build folder" : " in the pages' scripts"}`);

    // 5. one care save before the clock starts, to prove the transport end to end
    const submissions: (Submission & { visitor: number; catId: string })[] = [];
    const save = async (v: number, index: number, route = "ACTION logCareAction"): Promise<void> => {
      const s = visitors[v];
      const catId = s.catIds[(v + index) % s.catIds.length];
      const requestId = randomUUID();
      const input = { catId, requestId, actions: [{ type: index % 3 === 2 ? "water" : "seen" }], localTime: null, note: null, directlySeen: true, source: "manual", repeatWarningShown: false };
      const r = await client.action(s, route, `/cats/${catId}/log`, actionIds.logCareAction, [input]);
      const data = r.result?.ok ? (r.result.data as { logIds?: unknown } | undefined) : undefined;
      const ids = Array.isArray(data?.logIds) ? data.logIds.filter((x): x is string => typeof x === "string") : [];
      const limited = r.result && !r.result.ok && r.result.code === "rate_limited";
      client.record(route, r.ms, r.status, r.result?.ok ? "ok" : limited ? "expected" : "error", r.result?.ok ? undefined : (r.note ?? (r.result ? r.result.code : "no_result")));
      submissions.push({ requestId, acknowledged: !!r.result?.ok, ids, visitor: v, catId });
    };
    await save(0, 0, "ACTION logCareAction (setup)");
    const first = submissions[0];
    if (!first.acknowledged || first.ids.length === 0) {
      const last = client.samples[client.samples.length - 1];
      step("care save", false, `the first care save was not acknowledged (status ${last.status}, ${last.note ?? "no detail"}). The server action transport does not work against this build.`);
    }
    step("care save", true, `acknowledged with ${first.ids.length} row id(s)`);

    // 6. photo identification: the first request, then one at a time
    const identifyOutcomes = (label: string) => (text: string, status: number): { outcome: Outcome; note: string } => {
      if (status === 429) return { outcome: "expected", note: "rate_limited" };
      if (status !== 200) return { outcome: "error", note: `status_${status}` };
      try {
        const j = JSON.parse(text) as { status?: string; reason?: string | null };
        if (j.status === "unavailable") return j.reason === "busy" ? { outcome: "expected", note: "busy" } : { outcome: "error", note: `unavailable_${j.reason ?? "unknown"}` };
        return { outcome: "ok", note: j.status ?? "unknown" };
      } catch {
        return { outcome: "error", note: `${label}_not_json` };
      }
    };
    const identify = async (v: number, route: string): Promise<{ ms: number; outcome: Outcome; note: string }> => {
      const form = new FormData();
      form.set("photo", new File([new Uint8Array(photo)], "photo.jpg", { type: "image/jpeg" }));
      const r = await client.send(visitors[v], "POST", "/api/identify", { body: form });
      const judged = r.status === 0 ? { outcome: "error" as Outcome, note: r.error ?? "network_error" } : identifyOutcomes("identify")(r.text, r.status);
      client.record(route, r.ms, r.status, judged.outcome, judged.outcome === "ok" ? undefined : judged.note);
      return { ms: r.ms, ...judged };
    };
    let firstIdentify: LoadReport["identify"]["first"] = null;
    const serialWarm: number[] = [];
    if (o.serialUploads > 0 || o.mix.burstPerVisitor > 0) {
      const f = await identify(0, "POST /api/identify (first)");
      firstIdentify = { ms: Math.round(f.ms), status: f.note };
      if (f.outcome === "error") warnings.push(`the first identify request failed (${f.note}); photo results below describe a failing or disabled inference path`);
    }
    for (let i = 0; i < o.serialUploads; i++) {
      const r = await identify(i % visitors.length, "POST /api/identify (serial warm)");
      if (r.outcome === "ok") serialWarm.push(r.ms);
    }
    console.log(`[loadtest] serial uploads done (${serialWarm.length}/${o.serialUploads} completed); starting the ${o.mix.durationSeconds} s timed phase with ${o.mix.visitors} visitors`);

    // 7. the timed phase
    const reviews = { rounds: 0, decided: 0, lostRaceAsDesigned: 0, skipped: 0, errors: 0 };
    const burst: number[] = [];
    const burstOutcomes: Record<string, number> = {};
    const busy = new Set<string>();
    let overlapsSkipped = 0;
    const pending: Promise<void>[] = [];

    const page = async (v: number, s: Extract<Step, { kind: "page" }>) => {
      const session = visitors[v];
      const [route, pathname] = s.page === "home" ? ["GET /", "/"] : s.page === "cats" ? ["GET /cats", "/cats"] : ["GET /cats/[id]", `/cats/${session.catIds[s.index % session.catIds.length]}`];
      const r = await client.send(session, "GET", pathname);
      const location = r.headers?.get("location") ?? "";
      client.record(route, r.ms, r.status, r.status === 200 ? "ok" : "error", r.status === 200 ? undefined : r.status === 0 ? (r.error ?? "network_error") : /sign-in/.test(location) ? "session_lost" : `status_${r.status}`);
      if (s.page === "home" && o.mapPath) {
        // A tile archive (.pmtiles) is read in byte ranges and must answer 206; any other map file is fetched whole.
        const ranged = /\.pmtiles$/i.test(o.mapPath);
        const want = ranged ? 206 : 200;
        const m = await client.send(null, "GET", o.mapPath, ranged ? { headers: { range: "bytes=0-16383" } } : {});
        client.record(ranged ? "GET map file (Range)" : "GET map file", m.ms, m.status, m.status === want ? "ok" : "error", m.status === want ? undefined : m.status === 0 ? (m.error ?? "network_error") : `status_${m.status}_not_${want}`);
      }
    };
    const poll = async (v: number) => {
      const r = await client.send(visitors[v], "GET", "/api/revision");
      client.record("GET /api/revision", r.ms, r.status, r.status === 200 ? "ok" : "error", r.status === 200 ? undefined : r.status === 0 ? (r.error ?? "network_error") : r.status === 401 ? "session_lost" : `status_${r.status}`);
    };
    const upload = async (v: number) => {
      const r = await identify(v, "POST /api/identify (burst)");
      burstOutcomes[r.note] = (burstOutcomes[r.note] ?? 0) + 1;
      if (r.outcome === "ok") burst.push(r.ms);
    };
    const review = async (round: number) => {
      reviews.rounds++;
      if (!canReview) {
        reviews.skipped++;
        return;
      }
      const requester = requesters[round % requesters.length];
      const asked = await client.action(requester, "ACTION requestVerificationAction", "/me/verification", actionIds.requestVerificationAction, ["Load test request. Not a real person."]);
      // "already pending" is fine: there is something to decide either way
      const askedOk = asked.result?.ok || (asked.result && !asked.result.ok && (asked.result.code === "conflict" || asked.result.code === "rate_limited"));
      client.record("ACTION requestVerificationAction", asked.ms, asked.status, asked.result?.ok ? "ok" : askedOk ? "expected" : "error", asked.result?.ok ? undefined : (asked.note ?? (asked.result ? asked.result.code : "no_result")));
      const queue = await client.send(moderators[0], "GET", "/moderation");
      client.record("GET /moderation", queue.ms, queue.status, queue.status === 200 ? "ok" : "error", queue.status === 200 ? undefined : `status_${queue.status || queue.error}`);
      const requestId = extractPropIds(queue.text, "requestId")[0];
      if (!requestId) {
        reviews.skipped++;
        warnings.push(`review round ${round + 1}: no pending verification request was found on /moderation, so nothing was decided`);
        return;
      }
      const decide = (m: Session) => client.action(m, "ACTION decideVerificationAction", "/moderation", actionIds.decideVerificationAction, [{ requestId, approve: false, reason: "Load test decision, not a real review." }]);
      const results = await Promise.all(moderators.map(decide));
      for (const r of results) {
        if (r.result?.ok) {
          reviews.decided++;
          client.record("ACTION decideVerificationAction", r.ms, r.status, "ok");
        } else if (r.result && r.result.code === "conflict") {
          reviews.lostRaceAsDesigned++;
          client.record("ACTION decideVerificationAction", r.ms, r.status, "expected", "already_decided");
        } else {
          reviews.errors++;
          client.record("ACTION decideVerificationAction", r.ms, r.status, "error", r.note ?? (r.result ? r.result.code : "no_result"));
        }
      }
      if (results.filter((r) => r.result?.ok).length > 1) warnings.push(`review round ${round + 1}: BOTH moderators' decisions were accepted for the same request`);
    };

    const timedStart = Date.now();
    let lastNote = 0;
    for (const s of steps) {
      const wait = timedStart + s.at * 1000 - Date.now();
      if (wait > 0) await sleep(wait);
      if (Date.now() - lastNote > 30_000) {
        lastNote = Date.now();
        console.log(`[loadtest] ${Math.round((Date.now() - timedStart) / 1000)} s · ${client.samples.length} requests · ${client.samples.filter((x) => x.outcome === "error").length} errors`);
      }
      // like a browser tab, a visitor does not start a second request of the same kind while the first is still out
      const key = s.kind === "upload" || s.kind === "review" ? null : `${s.visitor}:${s.kind}`;
      if (key && busy.has(key)) {
        overlapsSkipped++;
        continue;
      }
      if (key) busy.add(key);
      const job = s.kind === "page" ? page(s.visitor, s) : s.kind === "poll" ? poll(s.visitor) : s.kind === "save" ? save(s.visitor, s.index) : s.kind === "upload" ? upload(s.visitor) : review(s.round);
      pending.push(job.catch((e: Error) => { warnings.push(`a ${s.kind} step failed inside the tool: ${e.message}`); }).finally(() => { if (key) busy.delete(key); }));
    }
    const remaining = timedStart + o.mix.durationSeconds * 1000 - Date.now();
    if (remaining > 0) await sleep(remaining);
    await Promise.all(pending);
    if (overlapsSkipped) warnings.push(`${overlapsSkipped} scheduled steps were skipped because the visitor's previous request of the same kind had not finished (the server was slower than the schedule)`);
    console.log("[loadtest] timed phase finished; checking saved rows");

    // 8. reconcile what was acknowledged against what can be found now
    const found = new Set<string>();
    let savedRequestIds: Set<string> | null = null;
    let verifiedBy = "loading each acknowledged log's page as its author and looking for its cat (weaker than a database check: it cannot tell whether an unacknowledged request was saved)";
    if (o.verifyDb) {
      const url = process.env.LOADTEST_DATABASE_URL;
      if (!url) warnings.push("--verify-db was given but LOADTEST_DATABASE_URL is not set; fell back to page checks");
      else {
        try {
          const pg = (await import("pg")).default;
          const db = new pg.Client({ connectionString: url });
          await db.connect();
          try {
            const { rows } = await db.query<{ r: string; id: string }>("select client_request_id::text as r, id::text as id from public.care_logs where client_request_id = any($1::uuid[])", [submissions.map((s) => s.requestId)]);
            if (rows.length === 0 && submissions.some((s) => s.acknowledged)) {
              // Row-level security hides every row from the app's own database role when no member is set.
              warnings.push("the database connection saw none of the acknowledged saves, so it probably cannot read past row-level security "
                + "(LOADTEST_DATABASE_URL must be the admin connection); fell back to page checks");
            } else {
              savedRequestIds = new Set(rows.map((x) => x.r));
              for (const x of rows) found.add(x.id);
              verifiedBy = "database query by client request id";
            }
          } finally {
            await db.end();
          }
        } catch (e) {
          warnings.push(`database check failed (${(e as Error).message.slice(0, 120)}); fell back to page checks`);
        }
      }
    }
    if (savedRequestIds === null) {
      const todo = submissions.filter((s) => s.acknowledged).flatMap((s) => s.ids.map((id) => ({ id, s })));
      let next = 0;
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (next < todo.length) {
          const { id, s } = todo[next++];
          const r = await client.send(visitors[s.visitor], "GET", `/logs/${id}`);
          const ok = r.status === 200 && r.text.includes(`/cats/${s.catId}`);
          client.record("GET /logs/[id] (after the run)", r.ms, r.status, ok ? "ok" : "error", ok ? undefined : r.status === 200 ? "log_not_shown" : `status_${r.status || r.error}`);
          if (ok) found.add(id);
        }
      }));
    }
    const reconciliation = { ...reconcile(submissions, found, savedRequestIds), verifiedBy };

    // 9. report
    const host = sampler ? await sampler.stop() : [];
    if (sampler) warnings.push(...sampler.warnings);
    const local = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname);
    if (sampler && !local) warnings.push("memory and CPU figures were taken on the machine running this tool, not on the server; run `scripts/loadtest.ts sample` on the server for those");
    const perPersona = Math.ceil(o.mix.visitors / o.personas.length);
    if ((600 / o.mix.saveEverySeconds) * perPersona > 40) warnings.push("this mix asks for more than 40 care saves per account in 10 minutes, the app's own limit; refusals on that route are the limit, not the server's capacity");
    const routes = aggregateByRoute(client.samples);
    const report: LoadReport = {
      tool: "scripts/loadtest.ts", startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), target: base,
      sampledOn: `${process.platform} ${process.arch}, ${os.cpus().length} CPUs, ${(os.totalmem() / 1073741824).toFixed(1)} GiB (the machine running this tool)`,
      mix: { ...o.mix, serialUploads: o.serialUploads, personas: o.personas, photo: path.basename(o.photo), photoBytes: photo.length },
      schedule: describeSchedule(steps),
      setup, routes,
      targets: checkTargets(routes, [
        { match: /^GET \/api\/revision$|^ACTION (logCareAction|decideVerificationAction|requestVerificationAction)$/, p95Ms: 500, label: "ordinary API p95 ≤ 500 ms" },
        { match: /^POST \/api\/identify \(serial warm\)$/, p95Ms: 3000, label: "warm single photo p95 ≤ 3 s" },
      ]),
      identify: { first: firstIdentify, serialWarm: summarise(serialWarm), burst: summarise(burst), burstOutcomes, queueWait: estimateQueueWait(burst, serialWarm) },
      reviews, reconciliation,
      host: sampler ? summariseHost(host) : null,
      warnings,
      errors: client.samples.filter((s) => s.outcome === "error").slice(0, 50).map((s) => ({ route: s.route, status: s.status, note: s.note ?? "", at: s.at })),
    };
    writeFileSync(path.join(o.out!, "loadtest.json"), `${JSON.stringify({ ...report, hostSamples: host }, null, 2)}\n`);
    writeFileSync(path.join(o.out!, "loadtest.md"), renderMarkdown(report));
    const errors = client.samples.filter((s) => s.outcome === "error").length;
    console.log(`[loadtest] ${client.samples.length} requests, ${errors} errors, ${reconciliation.lost.length} lost writes. Wrote loadtest.json and loadtest.md to ${o.out}`);
    return errors > 0 || !reconciliation.consistent ? 2 : 0;
  } catch (e) {
    await sampler?.stop();
    if (e instanceof Stop) {
      // keep what was learned before the stop: a failed setup is evidence too
      writeFileSync(path.join(o.out!, "loadtest-failed.json"), `${JSON.stringify({ tool: "scripts/loadtest.ts", startedAt: startedAt.toISOString(), target: base, failed: e.message, setup, warnings }, null, 2)}\n`);
    }
    throw e;
  }
}

async function sampleOnly(o: Options): Promise<number> {
  const startedAt = new Date();
  mkdirSync(o.out!, { recursive: true });
  const sampler = startSampler(o.sampleEverySeconds, startedAt.getTime());
  console.log(`[loadtest] sampling memory every ${o.sampleEverySeconds} s for ${o.mix.durationSeconds} s (Ctrl+C to stop early)`);
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, o.mix.durationSeconds * 1000);
    process.once("SIGINT", () => { clearTimeout(timer); resolve(); });
  });
  const samples = await sampler.stop();
  const summary = summariseHost(samples);
  const sampledOn = `${process.platform} ${process.arch}, ${os.cpus().length} CPUs, ${(os.totalmem() / 1073741824).toFixed(1)} GiB`;
  writeFileSync(path.join(o.out!, "host-samples.json"), `${JSON.stringify({ tool: "scripts/loadtest.ts sample", startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), sampledOn, warnings: sampler.warnings, summary, samples }, null, 2)}\n`);
  const MiB = (n: number | null) => (n === null ? "—" : `${Math.round(n / 1048576)} MiB`);
  console.log(`[loadtest] ${summary.samples} samples · lowest available ${MiB(summary.minAvailableBytes)} of ${MiB(summary.totalBytes)} · peak combined resident ${MiB(summary.peakCombinedRssBytes)}`);
  for (const g of summary.groups) console.log(`[loadtest]   ${g.label}: ${g.maxProcesses} process(es), peak ${MiB(g.peakRssBytes)}`);
  for (const w of sampler.warnings) console.log(`[loadtest] warning: ${w}`);
  return summary.samples > 0 ? 0 : 2;
}

try {
  const options = parseOptions(process.argv.slice(2));
  process.exit(options.mode === "sample" ? await sampleOnly(options) : await run(options));
} catch (e) {
  if (e instanceof Stop) {
    if (e.message === HELP) {
      console.log(HELP);
      process.exit(0);
    }
    console.error(`[loadtest] STOPPED: ${e.message}`);
    process.exit(3);
  }
  throw e;
}
