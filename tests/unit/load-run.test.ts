// Pure parts of the v3 load run (scripts/load/lib.ts): options, the mixed-phase schedule, how a scan answer is
// judged, which process belongs to which service, and the pass/fail lines. No server, no database, no clock.
//   npx vitest run -c vitest.pure.config.mts tests/unit/load-run.test.ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_BASE_URL, DEFAULT_PHOTOS, TARGETS, UsageError, buildMixedSchedule, countSteps, fileStamp, findGuestActionField, groupServices,
  judgeScan, judgeTargets, parseArgs, parseNetstatListeners, parseSsListeners, portOf, scanBudget, splitVisitors, summariseMemory,
  type MixConfig, type Proc, type ServiceDef,
} from "../../scripts/load/lib";
import type { LatencySummary } from "../../scripts/lib/loadstats";

describe("options", () => {
  it("defaults: 10 visitors for 10 minutes against port 3200, 30 warm scans, a pair every 15 s", () => {
    const o = parseArgs([]);
    expect(o).toMatchObject({
      baseUrl: "http://localhost:3200", smoke: false, minutes: 10, visitors: 10, warmScans: 30, sampleRounds: 2, pairEverySeconds: 15,
      pageEverySeconds: 8, pollEverySeconds: 3, healthEverySeconds: 10, sampleEverySeconds: 5, sampleMemory: true, outDir: "docs/evidence/v3/load",
    });
    expect(DEFAULT_BASE_URL).toBe("http://localhost:3200");
    expect(o.personas).toEqual(["ben", "aisha", "mei", "chitra", "devi"]);
    expect(o.photos).toEqual([...DEFAULT_PHOTOS]);
  });

  it("--smoke: about 30 seconds, 2 visitors, 3 warm scans", () => {
    expect(parseArgs(["--smoke", "http://localhost:3000"])).toMatchObject({
      baseUrl: "http://localhost:3000", smoke: true, minutes: 0.5, visitors: 2, warmScans: 3, sampleRounds: 1, pairEverySeconds: 4, sampleEverySeconds: 3, rampSeconds: 2,
    });
  });

  it("an explicit value wins over the smoke default, wherever it is written", () => {
    expect(parseArgs(["--minutes", "2", "--smoke", "--visitors", "4"])).toMatchObject({ smoke: true, minutes: 2, visitors: 4, warmScans: 3 });
  });

  it("the base URL can be positional, --base-url or LOAD_BASE_URL, and is reduced to its origin", () => {
    expect(parseArgs(["http://127.0.0.1:3100/cats?x=1"]).baseUrl).toBe("http://127.0.0.1:3100");
    expect(parseArgs(["--base-url", "https://staging.example.org/"]).baseUrl).toBe("https://staging.example.org");
    expect(parseArgs([], { LOAD_BASE_URL: "http://localhost:4000" }).baseUrl).toBe("http://localhost:4000");
    expect(parseArgs(["http://localhost:5000"], { LOAD_BASE_URL: "http://localhost:4000" }).baseUrl).toBe("http://localhost:5000");
  });

  it("refuses what it cannot use", () => {
    expect(() => parseArgs(["--minutes"])).toThrow(UsageError);
    expect(() => parseArgs(["--minutes", "0"])).toThrow(/at least 0.05/);
    expect(() => parseArgs(["--visitors", "2.5"])).toThrow(/whole number/);
    expect(() => parseArgs(["--pair-every", "2"])).toThrow(/at least 4/); // 15 guest scans a minute is the ceiling
    expect(() => parseArgs(["--frobnicate"])).toThrow(/unknown option/);
    expect(() => parseArgs(["ftp://example.org"])).toThrow(/http or https/);
    expect(() => parseArgs(["not a url"])).toThrow(/is not a URL/);
    expect(() => parseArgs(["--personas", " , "])).toThrow(/at least one demo account/);
  });

  it("half the visitors are caretakers (rounded up), the rest guests", () => {
    expect(splitVisitors(10)).toEqual({ caretakers: 5, guests: 5 });
    expect(splitVisitors(2)).toEqual({ caretakers: 1, guests: 1 });
    expect(splitVisitors(1)).toEqual({ caretakers: 1, guests: 0 });
    expect(splitVisitors(7)).toEqual({ caretakers: 4, guests: 3 });
  });

  it("the file stamp is UTC and has no character Windows refuses", () => {
    expect(fileStamp(new Date("2026-12-25T04:07:09.123Z"))).toBe("2026-12-25T04-07-09Z");
  });
});

describe("the mixed-phase schedule", () => {
  const full: MixConfig = { durationSeconds: 600, visitors: 10, rampSeconds: 10, pageEverySeconds: 8, pollEverySeconds: 3, healthEverySeconds: 10, pairEverySeconds: 15 };
  const smoke: MixConfig = { durationSeconds: 30, visitors: 2, rampSeconds: 2, pageEverySeconds: 8, pollEverySeconds: 3, healthEverySeconds: 10, pairEverySeconds: 4 };

  it("10 visitors for 10 minutes: 748 page loads, 1,978 revision polls, 595 health checks, 40 scan pairs", () => {
    // pages: visitor v starts at v s and loads one every 8 s → 75 each for v = 0..7, 74 for v = 8 and 9
    // pairs: at 7.5 s, 22.5 s, … 592.5 s
    expect(countSteps(buildMixedSchedule(full))).toEqual({ page: 748, revision: 1978, health: 595, pair: 40 });
  });

  it("the same configuration always gives the same list, in time order, inside the duration", () => {
    const a = buildMixedSchedule(full), b = buildMixedSchedule(full);
    expect(a).toEqual(b);
    for (let i = 1; i < a.length; i++) expect(a[i].at).toBeGreaterThanOrEqual(a[i - 1].at);
    expect(a[0].at).toBe(0);
    expect(a[a.length - 1].at).toBeLessThan(600);
  });

  it("every visitor loads all four pages in rotation", () => {
    const pages = buildMixedSchedule(full).filter((s) => s.kind === "page");
    for (let v = 0; v < 10; v++) {
      const mine = pages.filter((s) => s.visitor === v).map((s) => s.path);
      expect(new Set(mine)).toEqual(new Set(["/", "/collection", "/community", "/cats"]));
      expect(mine.slice(0, 4)).toEqual(["/", "/collection", "/community", "/cats"].map((_, i, all) => all[(i + v) % 4]));
    }
  });

  it("scan pairs rotate over the caretakers and the guests, one pair at a time", () => {
    const pairs = buildMixedSchedule(full).filter((s) => s.kind === "pair");
    expect(pairs.slice(0, 6).map((p) => [p.at, p.caretaker, p.guest])).toEqual([[7.5, 0, 5], [22.5, 1, 6], [37.5, 2, 7], [52.5, 3, 8], [67.5, 4, 9], [82.5, 0, 5]]);
    // each guest is asked 8 times in the 10 minutes: 6 are allowed by the app, 2 are refused
    for (let g = 5; g < 10; g++) expect(pairs.filter((p) => p.guest === g)).toHaveLength(8);
    for (let c = 0; c < 5; c++) expect(pairs.filter((p) => p.caretaker === c)).toHaveLength(8);
    expect(new Set(pairs.map((p) => p.at)).size).toBe(pairs.length);
  });

  it("smoke: 2 visitors for 30 s", () => {
    const steps = buildMixedSchedule(smoke);
    // visitor 0 starts at 0 s, visitor 1 at 1 s; pages at 0, 8, 16, 24 and 1, 9, 17, 25; pairs at 2, 6, … 26
    expect(countSteps(steps)).toEqual({ page: 8, revision: 18, health: 6, pair: 7 });
    expect(steps.filter((s) => s.kind === "pair").map((p) => [p.caretaker, p.guest])).toEqual(new Array(7).fill([0, 1]));
  });

  it("a single visitor is a caretaker and scans alone", () => {
    const pairs = buildMixedSchedule({ ...smoke, visitors: 1 }).filter((s) => s.kind === "pair");
    expect(pairs.every((p) => p.caretaker === 0 && p.guest === -1)).toBe(true);
  });

  it("refuses a configuration it cannot schedule", () => {
    expect(() => buildMixedSchedule({ ...full, durationSeconds: 0 })).toThrow(/durationSeconds/);
    expect(() => buildMixedSchedule({ ...full, pairEverySeconds: Number.NaN })).toThrow(/pairEverySeconds/);
  });
});

describe("what the plan asks of the app's own limits", () => {
  const personas = ["ben", "aisha", "mei", "chitra", "devi"];

  it("defaults: no caretaker account goes past 15 scans, and 10 guest scans are expected to be limited", () => {
    // serial: 1 first + 30 warm = 31 over 5 accounts → 7, 6, 6, 6, 6; mixed: 40 pairs over 5 caretakers → 8 each
    const b = scanBudget({ warmScans: 30, personas, visitors: 10 }, 40);
    expect(b.caretakerScansPerAccountMax).toBe(15); // 7 + 8: exactly the app's allowance
    expect(b.guestScansPerGuestMax).toBe(8);
    expect(b.guestScansExpectedLimited).toBe(10); // (8 − 6) × 5 guests
    expect(b.notes).toHaveLength(1);
    expect(b.notes[0]).toContain("10 guest scans are expected to be refused");
  });

  it("smoke: 8 scans on the first account, one guest asked 7 times", () => {
    const b = scanBudget({ warmScans: 3, personas, visitors: 2 }, 7);
    expect(b.caretakerScansPerAccountMax).toBe(8); // the first scan + 7 pairs
    expect(b.guestScansPerGuestMax).toBe(7);
    expect(b.guestScansExpectedLimited).toBe(1);
  });

  it("warns when one caretaker account is asked for more than the app allows", () => {
    const b = scanBudget({ warmScans: 30, personas: ["ben"], visitors: 2 }, 40);
    expect(b.caretakerScansPerAccountMax).toBe(71);
    expect(b.notes[0]).toContain("up to 71 scans for one caretaker account");
  });

  it("no guests, no guest limit", () => {
    expect(scanBudget({ warmScans: 3, personas, visitors: 1 }, 7)).toMatchObject({ guestScansPerGuestMax: 0, guestScansExpectedLimited: 0, notes: [] });
  });
});

describe("the guest button's form", () => {
  const form = (inner: string) => `<main><form action="" encType="multipart/form-data" method="POST">${inner}</form></main>`;

  it("is found by its test id or by its words", () => {
    const hidden = '<input type="hidden" name="$ACTION_ID_40a1b2c3d4e5f60718293a4b5c6d7e8f9012345678"/>';
    expect(findGuestActionField(form(`${hidden}<button type="submit" data-testid="play-as-guest" class="x">Play as guest</button>`))).toBe("$ACTION_ID_40a1b2c3d4e5f60718293a4b5c6d7e8f9012345678");
    expect(findGuestActionField(form(`${hidden}<button type="submit">Continue as guest</button>`))).toBe("$ACTION_ID_40a1b2c3d4e5f60718293a4b5c6d7e8f9012345678");
  });

  it("is not confused with another form on the page, and is null when the demo is off", () => {
    const other = form('<input type="hidden" name="$ACTION_ID_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"/><input name="email"/><button>Log in</button>');
    const guest = form('<input type="hidden" name="$ACTION_ID_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"/><button data-testid="play-as-guest">Play as guest</button>');
    expect(findGuestActionField(other + guest)).toBe("$ACTION_ID_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
    expect(findGuestActionField(other)).toBeNull();
    expect(findGuestActionField("")).toBeNull();
  });
});

describe("judging a scan answer", () => {
  const body = (o: unknown) => JSON.stringify(o);

  it.each(["candidates", "no_match", "no_cat", "multiple_cats", "no_references"])("200 with status %s is a scan that ran", (status) => {
    expect(judgeScan(200, body({ status, candidates: [] }))).toEqual({ outcome: "ok", note: status, limited: null });
  });

  it("the guest limits are counted as limited, each under its own reason", () => {
    expect(judgeScan(429, body({ reason: "guest_scan_rate", error: { code: "rate_limited", message: "…" } }))).toEqual({ outcome: "expected", note: "guest_scan_rate", limited: "guest_scan_rate" });
    expect(judgeScan(503, body({ reason: "guest_scan_busy", error: { code: "unavailable", message: "…" } }))).toEqual({ outcome: "expected", note: "guest_scan_busy", limited: "guest_scan_busy" });
    expect(judgeScan(403, body({ reason: "guest_scan_off", error: { code: "forbidden", message: "…" } }))).toEqual({ outcome: "expected", note: "guest_scan_off", limited: "guest_scan_off" });
  });

  it("the 15-per-account limit and a full worker queue are limited too", () => {
    expect(judgeScan(429, body({ error: { code: "rate_limited", message: "…" } })).limited).toBe("account_rate_limited");
    expect(judgeScan(200, body({ status: "unavailable", reason: "busy" })).limited).toBe("worker_busy");
  });

  it("everything else is a failure", () => {
    expect(judgeScan(200, body({ status: "unavailable", reason: "timeout" }))).toEqual({ outcome: "error", note: "unavailable_timeout", limited: null });
    expect(judgeScan(200, body({ status: "unavailable", reason: "disabled" })).outcome).toBe("error");
    expect(judgeScan(200, "<html>").note).toBe("not_json");
    expect(judgeScan(200, body({ status: "surprise" })).note).toBe("unexpected_status_surprise");
    expect(judgeScan(401, body({ error: { code: "auth", message: "…" } }))).toEqual({ outcome: "error", note: "status_401_auth", limited: null });
    expect(judgeScan(403, body({ error: { code: "forbidden", message: "Cross-site requests aren't allowed." } })).note).toBe("status_403_forbidden");
    expect(judgeScan(422, body({ error: { code: "invalid", message: "…" } })).outcome).toBe("error");
    expect(judgeScan(500, "").note).toBe("status_500");
    expect(judgeScan(503, body({ error: { code: "unavailable", message: "…" } })).outcome).toBe("error"); // a 503 that is not the guest limit
    expect(judgeScan(429, "slow down").note).toBe("status_429");
    expect(judgeScan(499, body({ reason: "cancelled" })).outcome).toBe("error");
  });
});

describe("which process is which service", () => {
  const MB = 1048576;
  const defs: ServiceDef[] = [
    { key: "web", label: "Node server (Next.js)", port: 3200 },
    { key: "worker", label: "AI worker", port: 8791 },
    { key: "postgres", label: "PostgreSQL", port: 54329 },
  ];
  const p = (pid: number, ppid: number, name: string, mb: number, commandLine: string): Proc => ({ pid, ppid, name, rssBytes: mb * MB, commandLine });
  // modelled on a development machine: one launcher starts PostgreSQL, the worker and Next; other node and python jobs run beside them
  const table: Proc[] = [
    p(100, 1, "node.exe", 15, '"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js" run start'),
    p(110, 100, "node.exe", 10, '"C:\\Program Files\\nodejs\\node.exe" --require C:\\repo\\node_modules\\tsx\\dist\\preflight.cjs C:\\repo\\scripts\\dev.ts start'),
    p(200, 110, "postgres.exe", 14, "C:\\Temp\\pgbin\\bin\\postgres.exe -D C:\\repo\\.data\\pg -p 54329"),
    p(201, 200, "postgres.exe", 16, '"C:/Temp/pgbin/bin/postgres.exe" --forkchild="checkpointer" 5936'),
    p(202, 200, "postgres.exe", 30, '"C:/Temp/pgbin/bin/postgres.exe" --forkbackend 6000'),
    p(300, 110, "node.exe", 16, '"C:\\Program Files\\nodejs\\node.exe" node_modules\\tsx\\dist\\cli.mjs worker\\server.ts'),
    p(301, 300, "node.exe", 380, '"C:\\Program Files\\nodejs\\node.exe" --require C:\\repo\\node_modules\\tsx\\dist\\preflight.cjs worker\\server.ts'),
    p(400, 110, "node.exe", 10, '"C:\\Program Files\\nodejs\\node.exe" node_modules\\next\\dist\\bin\\next start -p 3200 -H 127.0.0.1'),
    p(401, 400, "node.exe", 300, '"C:\\Program Files\\nodejs\\node.exe" C:\\repo\\node_modules\\next\\dist\\server\\lib\\start-server.js'),
    p(402, 401, "node.exe", 50, '"node" C:\\repo\\.next\\server\\chunks\\pool_entry.js'),
    // a second copy of the app (the development server on port 3000) and unrelated jobs
    p(500, 1, "node.exe", 12, '"C:\\Program Files\\nodejs\\node.exe" node_modules\\next\\dist\\bin\\next dev -p 3000 -H 127.0.0.1'),
    p(501, 500, "node.exe", 540, '"C:\\Program Files\\nodejs\\node.exe" C:\\repo\\node_modules\\next\\dist\\server\\lib\\start-server.js'),
    p(600, 1, "node.exe", 430, '"C:\\Program Files\\nodejs\\node.exe" C:\\repo\\node_modules\\tsx\\dist\\cli.mjs eval/reid/v2/d01-embed.ts'),
    p(700, 1, "python.exe", 1074, "python.exe tools/sx_r4_run.py run --label smoke"),
  ];
  const listeners = new Map<number, number[]>([[3200, [401]], [8791, [301]], [54329, [200]], [3000, [501]]]);

  it("by port: the listener, its children, and its own launcher, never the shared launcher or the other copy", () => {
    const [web, worker, postgres] = groupServices(table, listeners, defs);
    expect(web).toEqual({ key: "web", identifiedBy: "port", runtime: "node", processes: 3, rssBytes: (300 + 50 + 10) * MB }); // 401, 402 and its launcher 400
    expect(worker).toEqual({ key: "worker", identifiedBy: "port", runtime: "node", processes: 2, rssBytes: (380 + 16) * MB }); // 301 and its launcher 300
    expect(postgres).toEqual({ key: "postgres", identifiedBy: "port", runtime: "postgres", processes: 3, rssBytes: (14 + 16 + 30) * MB });
    // 816 MiB in total: the dev server on port 3000 (552 MiB), the embedding job and the python job are not in it
    expect(web.rssBytes + worker.rssBytes + postgres.rssBytes).toBe(816 * MB);
  });

  it("a Python worker is recognised by the port it listens on, whatever it is written in", () => {
    const py = [...table.filter((x) => x.pid !== 300 && x.pid !== 301), p(310, 110, "python3.12", 900, "/usr/bin/python3.12 -m uvicorn worker.app:app --port 8791")];
    const worker = groupServices(py, new Map([...listeners, [8791, [310]]]), defs)[1];
    expect(worker).toEqual({ key: "worker", identifiedBy: "port", runtime: "python", processes: 1, rssBytes: 900 * MB });
  });

  it("with no listeners at all it falls back to command lines, and says so", () => {
    const [web, worker, postgres] = groupServices(table, new Map(), defs);
    // both copies of the web server are then indistinguishable: 400, 401, 500, 501 (the pool child 402 has no telling command line)
    expect(web).toMatchObject({ identifiedBy: "command line", processes: 4, rssBytes: (10 + 300 + 12 + 540) * MB });
    expect(worker).toMatchObject({ identifiedBy: "command line", processes: 2, rssBytes: 396 * MB });
    expect(postgres).toMatchObject({ identifiedBy: "command line", processes: 3, rssBytes: 60 * MB });
  });

  it("a service that is not running is 'not found' with zero bytes", () => {
    const noWorker = table.filter((x) => x.pid !== 300 && x.pid !== 301);
    expect(groupServices(noWorker, listeners, defs)[1]).toEqual({ key: "worker", identifiedBy: "not found", runtime: null, processes: 0, rssBytes: 0 });
    expect(groupServices([], new Map(), defs).map((s) => s.identifiedBy)).toEqual(["not found", "not found", "not found"]);
  });

  it("a process is counted for one service only", () => {
    // a single process listening on both the web and the worker port
    const both = groupServices([p(1, 0, "node.exe", 100, "node server.js")], new Map([[3200, [1]], [8791, [1]]]), defs);
    expect(both.map((s) => [s.processes, s.rssBytes])).toEqual([[1, 100 * MB], [0, 0], [0, 0]]);
  });

  it("Linux process names: next-server and postgres", () => {
    const linux: Proc[] = [
      p(10, 1, "next-server", 280, "next-server (v16.5.3)"),
      p(20, 1, "MainThread", 420, "/usr/local/bin/node node_modules/tsx/dist/cli.mjs worker/server.ts"),
      p(30, 1, "postgres", 40, "/usr/lib/postgresql/18/bin/postgres -D /var/lib/postgresql/18/main"),
      p(31, 30, "postgres", 25, "postgres: 18/main: ranew_app ranew 127.0.0.1(51234) idle"),
    ];
    const noRoot = groupServices(linux, new Map([[3200, [10]], [8791, [20]]]), defs); // ss without root: no pid for another user's socket
    expect(noRoot.map((s) => [s.identifiedBy, s.processes, s.rssBytes / MB])).toEqual([["port", 1, 280], ["port", 1, 420], ["command line", 2, 65]]);
  });
});

describe("listeners and ports", () => {
  it("reads Windows netstat lines", () => {
    const m = parseNetstatListeners([
      "TCP    127.0.0.1:3000         0.0.0.0:0              LISTENING       28012",
      "TCP    0.0.0.0:54329          0.0.0.0:0              LISTENING       50492",
      "TCP    [::]:54329             [::]:0                 LISTENING       50492",
      "TCP    [::1]:8791             [::]:0                 LISTENING       44688",
      "TCP    127.0.0.1:51000        127.0.0.1:3000         ESTABLISHED     999",
      "UDP    0.0.0.0:5353           *:*                                    1234",
    ]);
    expect([...m.entries()]).toEqual([[3000, [28012]], [54329, [50492]], [8791, [44688]]]);
  });

  it("reads Linux ss lines, skipping sockets whose owner is hidden", () => {
    const m = parseSsListeners([
      'LISTEN 0      511        127.0.0.1:3000       0.0.0.0:*    users:(("next-server",pid=1234,fd=21))',
      'LISTEN 0      511        127.0.0.1:8791       0.0.0.0:*    users:(("node",pid=1300,fd=19),("node",pid=1301,fd=19))',
      "LISTEN 0      200        127.0.0.1:5432       0.0.0.0:*",
      'LISTEN 0      4096           [::1]:5432          [::]:*    users:(("postgres",pid=900,fd=7))',
    ].join("\n"));
    expect([...m.entries()]).toEqual([[3000, [1234]], [8791, [1300, 1301]], [5432, [900]]]);
  });

  it("takes only the port from a connection string", () => {
    expect(portOf("postgres://ranew_app:not-a-real-secret@127.0.0.1:54329/ranew")).toBe(54329);
    expect(portOf("postgres://ranew_app:not-a-real-secret@127.0.0.1/ranew")).toBe(5432);
    expect(portOf("http://127.0.0.1:8791")).toBe(8791);
    expect(portOf("https://example.org")).toBe(443);
    expect(portOf(undefined)).toBeNull();
    expect(portOf("not a url")).toBeNull();
  });
});

describe("memory summary", () => {
  const MB = 1048576;
  const defs: ServiceDef[] = [{ key: "web", label: "web", port: 3200 }, { key: "worker", label: "worker", port: 8791 }, { key: "postgres", label: "pg", port: 5432 }];
  const point = (at: number, web: number, worker: number, pg: number, how: "port" | "command line" | "not found" = "port") => ({
    at, services: [
      { key: "web" as const, identifiedBy: "port" as const, runtime: "node", processes: 1, rssBytes: web * MB },
      { key: "worker" as const, identifiedBy: how, runtime: how === "not found" ? null : "node", processes: how === "not found" ? 0 : 2, rssBytes: worker * MB },
      { key: "postgres" as const, identifiedBy: "port" as const, runtime: "postgres", processes: 12, rssBytes: pg * MB },
    ],
  });

  it("the peak is the largest total at one moment, not the sum of each service's own peak", () => {
    const s = summariseMemory([point(0, 300, 100, 200), point(5, 250, 900, 210), point(10, 400, 300, 220)], defs);
    expect(s.samples).toBe(3);
    expect(s.peakTotalBytes).toBe((250 + 900 + 210) * MB); // 1,360 MiB at 5 s; the per-service peaks would add to 1,520
    expect(s.peakTotalAtSeconds).toBe(5);
    expect(s.services.map((x) => [x.peakBytes / MB, x.lastBytes / MB, x.processesMax])).toEqual([[400, 400, 1], [900, 300, 2], [220, 220, 12]]);
    expect(s.seriesMiB).toEqual([[0, 300, 100, 200, 600], [5, 250, 900, 210, 1360], [10, 400, 300, 220, 920]]);
  });

  it("reports the weakest identification seen, so one good sample cannot hide a missing service", () => {
    expect(summariseMemory([point(0, 1, 1, 1), point(5, 1, 0, 1, "not found")], defs).services[1].identifiedBy).toBe("not found");
    expect(summariseMemory([point(0, 1, 1, 1, "command line"), point(5, 1, 1, 1)], defs).services[1].identifiedBy).toBe("command line");
  });

  it("no samples: nothing is claimed", () => {
    const s = summariseMemory([], defs);
    expect(s).toMatchObject({ samples: 0, peakTotalBytes: null, peakTotalAtSeconds: null, seriesMiB: [] });
    expect(s.services.map((x) => x.identifiedBy)).toEqual(["not found", "not found", "not found"]);
  });
});

describe("pass and fail lines", () => {
  const GiB = 1024 ** 3;
  const lat = (p95: number, count = 100): LatencySummary => ({ count, min: 1, p50: p95 / 2, p95, p99: p95, max: p95, mean: p95 / 2 });

  it("the three targets: services under 8 GiB, API p95 under 500 ms, warm scan p95 under 3 s", () => {
    expect(TARGETS).toEqual({ servicesBytes: 8 * GiB, apiP95Ms: 500, warmScanP95Ms: 3000 });
    const lines = judgeTargets({ peakServicesBytes: 1.5 * GiB, servicesAllFound: true, api: lat(120), warmScan: lat(2400, 30) });
    expect(lines.map((l) => l.verdict)).toEqual(["pass", "pass", "pass"]);
    expect(lines.map((l) => l.line)).toEqual([
      "PASS    services peak resident memory: 1.50 GiB (target: under 8 GiB)",
      "PASS    API p95 (GET /api/health and GET /api/revision): 120 ms over 100 calls (target: under 500 ms)",
      "PASS    warm single-photo scan p95 (caretaker, one at a time): 2.40 s over 30 scans (target: under 3 s)",
    ]);
  });

  it("'under' is strict: exactly on a limit fails", () => {
    const lines = judgeTargets({ peakServicesBytes: 8 * GiB, servicesAllFound: true, api: lat(500), warmScan: lat(3000, 30) });
    expect(lines.map((l) => l.verdict)).toEqual(["fail", "fail", "fail"]);
    expect(lines[2].line).toBe("FAIL    warm single-photo scan p95 (caretaker, one at a time): 3.00 s over 30 scans (target: under 3 s)");
    expect(judgeTargets({ peakServicesBytes: 8 * GiB - 1, servicesAllFound: true, api: lat(499.9), warmScan: lat(2999.9, 30) }).map((l) => l.verdict)).toEqual(["pass", "pass", "pass"]);
  });

  it("nothing measured is 'no data', never a pass", () => {
    const lines = judgeTargets({ peakServicesBytes: null, servicesAllFound: false, api: null, warmScan: null });
    expect(lines.map((l) => l.verdict)).toEqual(["no data", "no data", "no data"]);
    expect(lines[0].line).toBe("NO DATA services peak resident memory: not measured (target: under 8 GiB)");
  });

  it("a memory total that misses a service cannot pass, but can still fail", () => {
    expect(judgeTargets({ peakServicesBytes: 1 * GiB, servicesAllFound: false, api: null, warmScan: null })[0]).toMatchObject({ verdict: "no data", actual: "1.00 GiB (a service was not found, so this is incomplete)" });
    expect(judgeTargets({ peakServicesBytes: 9 * GiB, servicesAllFound: false, api: null, warmScan: null })[0].verdict).toBe("fail");
  });
});
