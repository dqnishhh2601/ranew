// Statistics, reconciliation, schedule and parsing helpers behind scripts/loadtest.ts. Pure: no server, no network.
//   npx vitest run -c vitest.pure.config.mts tests/unit/loadstats.test.ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MIX, aggregateByRoute, applySetCookies, asActionResult, buildSchedule, checkTargets, cookieHeader, cpuBusyBetween, describeSchedule,
  estimateQueueWait, extractCatIds, extractPropIds, extractScriptUrls, findFormActionField, labelProcess, parseActionReply, parseMeminfo,
  parseServerReferenceManifest, parseServerReferences, percentile, reconcile, renderMarkdown, summarise, summariseHost,
  type HostSample, type LoadReport, type Sample, type Submission,
} from "../../scripts/lib/loadstats";

const sample = (route: string, ms: number, status = 200, outcome: Sample["outcome"] = "ok", note?: string): Sample => ({ route, ms, status, outcome, note, at: 0 });

describe("percentiles", () => {
  it("uses the nearest-rank definition", () => {
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile(hundred, 95)).toBe(95);
    expect(percentile(hundred, 99)).toBe(99);
    expect(percentile(hundred, 100)).toBe(100);
    expect(percentile(hundred, 0)).toBe(1);
    expect(percentile([4, 1, 3, 2], 50)).toBe(2);
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 1000], 95)).toBe(1000);
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 1000], 90)).toBe(90);
  });

  it("handles one sample, no samples and unsorted input without changing it", () => {
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 95)).toBeNull();
    const input = [3, 1, 2];
    percentile(input, 50);
    expect(input).toEqual([3, 1, 2]);
    expect(() => percentile([1], 101)).toThrow();
  });

  it("summarises a list", () => {
    expect(summarise([100, 200, 300, 400])).toEqual({ count: 4, min: 100, p50: 200, p95: 400, p99: 400, max: 400, mean: 250 });
    expect(summarise([])).toBeNull();
  });
});

describe("per-route aggregation", () => {
  const samples = [
    sample("GET /", 120), sample("GET /", 80), sample("GET /", 400),
    sample("GET /api/revision", 12), sample("GET /api/revision", 15), sample("GET /api/revision", 900, 503, "error", "status_503"),
    sample("GET /api/revision", 30_000, 0, "error", "timeout"),
    sample("POST /api/identify (burst)", 2500), sample("POST /api/identify (burst)", 300, 200, "expected", "busy"),
  ];
  const stats = aggregateByRoute(samples);

  it("groups by route in a stable order with counts, statuses and notes", () => {
    expect(stats.map((s) => s.route)).toEqual(["GET /", "GET /api/revision", "POST /api/identify (burst)"]);
    expect(stats[1]).toMatchObject({ count: 4, ok: 2, expected: 0, errors: 2, errorRate: 0.5, statuses: { "200": 2, "503": 1, "0": 1 }, notes: { status_503: 1, timeout: 1 } });
    expect(stats[2]).toMatchObject({ count: 2, ok: 1, expected: 1, errors: 0, notes: { busy: 1 } });
  });

  it("leaves requests that never got a response out of the latency figures", () => {
    expect(stats[1].latency).toMatchObject({ count: 3, p50: 15, p95: 900, max: 900 });
    expect(stats[0].latency).toMatchObject({ count: 3, p50: 120, p95: 400 });
  });

  it("compares p95 with a target per route", () => {
    const verdicts = checkTargets([...stats, ...aggregateByRoute([sample("ACTION logCareAction", 30_000, 0, "error", "timeout")])], [
      { match: /^GET \/api\/|^ACTION /, p95Ms: 500, label: "ordinary API p95 ≤ 500 ms" },
      { match: /identify \(burst\)/, p95Ms: 3000, label: "p95 ≤ 3 s" },
    ]);
    expect(verdicts).toEqual([
      { route: "GET /api/revision", label: "ordinary API p95 ≤ 500 ms", p95: 900, limit: 500, verdict: "missed" },
      { route: "POST /api/identify (burst)", label: "p95 ≤ 3 s", p95: 2500, limit: 3000, verdict: "met" },
      { route: "ACTION logCareAction", label: "ordinary API p95 ≤ 500 ms", p95: null, limit: 500, verdict: "no data" },
    ]);
  });

  it("estimates queue wait as time beyond a typical warm request", () => {
    const q = estimateQueueWait([900, 1800, 2700, 3600], [800, 900, 1000]);
    expect(q.baselineMs).toBe(900);
    expect(q.wait).toMatchObject({ count: 4, min: 0, p50: 900, max: 2700 });
    expect(estimateQueueWait([500], [])).toEqual({ baselineMs: null, wait: null });
    expect(estimateQueueWait([], [800])).toEqual({ baselineMs: 800, wait: null });
  });
});

describe("reconciling submitted ids against saved ids", () => {
  const sub = (requestId: string, acknowledged: boolean, ids: string[] = []): Submission => ({ requestId, acknowledged, ids });

  it("is consistent when every acknowledged save is found", () => {
    const r = reconcile([sub("r1", true, ["a"]), sub("r2", true, ["b", "c"])], new Set(["a", "b", "c"]), new Set(["r1", "r2"]));
    expect(r).toMatchObject({ submitted: 2, acknowledged: 2, confirmed: 2, lost: [], notSaved: [], savedWithoutAcknowledgement: [], unverified: [], consistent: true });
  });

  it("reports an acknowledged save that cannot be found as lost", () => {
    const r = reconcile([sub("r1", true, ["a"]), sub("r2", true, ["b", "c"])], new Set(["a", "b"]), new Set(["r1", "r2"]));
    expect(r.lost).toEqual([{ requestId: "r2", missingIds: ["c"] }]);
    expect(r.confirmed).toBe(1);
    expect(r.consistent).toBe(false);
  });

  it("treats success with no row ids as lost", () => {
    expect(reconcile([sub("r1", true, [])], new Set(), new Set()).lost).toEqual([{ requestId: "r1", missingIds: [] }]);
  });

  it("separates unacknowledged requests that were saved from those that were not", () => {
    const r = reconcile([sub("r1", false), sub("r2", false), sub("r3", true, ["x"])], new Set(["x"]), new Set(["r2", "r3"]));
    expect(r.notSaved).toEqual(["r1"]);
    expect(r.savedWithoutAcknowledgement).toEqual(["r2"]);
    expect(r.consistent).toBe(true);
  });

  it("says so when unacknowledged requests could not be checked", () => {
    const r = reconcile([sub("r1", false), sub("r3", true, ["x"])], new Set(["x"]), null);
    expect(r.unverified).toEqual(["r1"]);
    expect(r.notSaved).toEqual([]);
    expect(r.consistent).toBe(true);
  });

  it("flags a request id sent twice and a row id returned for two different requests", () => {
    const r = reconcile([sub("r1", true, ["a"]), sub("r1", true, ["a"]), sub("r2", true, ["a"])], new Set(["a"]), new Set(["r1", "r2"]));
    expect(r.duplicateRequestIds).toEqual(["r1"]);
    expect(r.idsSharedAcrossRequests).toEqual(["a"]);
    expect(r.consistent).toBe(false);
  });

  it("an empty run is consistent", () => {
    expect(reconcile([], new Set())).toMatchObject({ submitted: 0, consistent: true });
  });
});

describe("host memory", () => {
  const MiB = 1048576;
  const at = (n: number, available: number, groups: [string, number, number][], extra: Partial<HostSample> = {}): HostSample =>
    ({ at: n, totalBytes: 12288 * MiB, availableBytes: available * MiB, swapUsedBytes: 0, cpuBusyPercent: null, groups: groups.map(([label, processes, rss]) => ({ label, processes, rssBytes: rss * MiB })), ...extra });

  it("keeps the lowest available memory and each group's peak", () => {
    const s = summariseHost([
      at(0, 9000, [["node: next server", 1, 300], ["postgres", 6, 200]], { cpuBusyPercent: 10 }),
      at(5, 7000, [["node: next server", 1, 450], ["postgres", 9, 380], ["node: inference worker", 1, 900]], { cpuBusyPercent: 90, swapUsedBytes: 64 * MiB }),
      at(10, 8000, [["node: next server", 1, 400], ["postgres", 7, 300], ["node: inference worker", 1, 700]], { cpuBusyPercent: 50 }),
    ]);
    expect(s).toMatchObject({ samples: 3, totalBytes: 12288 * MiB, minAvailableBytes: 7000 * MiB, maxSwapUsedBytes: 64 * MiB, cpuBusy: { mean: 50, max: 90 }, peakCombinedRssBytes: 1730 * MiB });
    expect(s.groups).toEqual([
      { label: "node: inference worker", maxProcesses: 1, peakRssBytes: 900 * MiB, lastRssBytes: 700 * MiB },
      { label: "node: next server", maxProcesses: 1, peakRssBytes: 450 * MiB, lastRssBytes: 400 * MiB },
      { label: "postgres", maxProcesses: 9, peakRssBytes: 380 * MiB, lastRssBytes: 300 * MiB },
    ]);
  });

  it("carries control-group peaks and out-of-memory kills", () => {
    const s = summariseHost([
      at(0, 9000, [], { cgroups: [{ unit: "ranew-worker.service", currentBytes: 500 * MiB, peakBytes: null, oomKills: 0 }] }),
      at(5, 9000, [], { cgroups: [{ unit: "ranew-worker.service", currentBytes: 400 * MiB, peakBytes: 950 * MiB, oomKills: 1 }] }),
    ]);
    expect(s.cgroups).toEqual([{ unit: "ranew-worker.service", peakBytes: 950 * MiB, oomKills: 1 }]);
    expect(s.peakCombinedRssBytes).toBeNull();
  });

  it("copes with nothing sampled", () => {
    expect(summariseHost([])).toMatchObject({ samples: 0, minAvailableBytes: null, cpuBusy: null, groups: [], peakCombinedRssBytes: null });
  });

  it("labels processes without keeping their command lines", () => {
    expect(labelProcess("node.exe", String.raw`"C:\Program Files\nodejs\node.exe" node_modules\next\dist\bin\next start -p 3100 -H 127.0.0.1`)).toBe("node: next server");
    expect(labelProcess("next-server (v1", "next-server (v16.5.3)")).toBe("node: next server");
    expect(labelProcess("node", "/usr/local/bin/node node_modules/tsx/dist/cli.mjs worker/server.ts")).toBe("node: inference worker");
    expect(labelProcess("MainThread", "/usr/local/bin/node --require x worker/server.ts")).toBe("node: inference worker");
    expect(labelProcess("postgres", "postgres: ranew_app ranew 127.0.0.1(51234) idle")).toBe("postgres");
    expect(labelProcess("postgres.exe", String.raw`C:\somewhere\bin\postgres.exe -D data`)).toBe("postgres");
    expect(labelProcess("caddy", "/usr/bin/caddy run --config /etc/caddy/Caddyfile")).toBe("caddy");
    expect(labelProcess("node", "node node_modules/tsx/dist/cli.mjs scripts/loadtest.ts run")).toBeNull();
    expect(labelProcess("node.exe", "node something-else.js")).toBe("node: other");
    expect(labelProcess("bash", "/bin/bash -c ls")).toBeNull();
  });

  it("reads /proc/meminfo and /proc/stat", () => {
    const meminfo = "MemTotal:       12003456 kB\nMemFree:          200000 kB\nMemAvailable:    8000000 kB\nSwapTotal:       2097148 kB\nSwapFree:        2000000 kB\n";
    expect(parseMeminfo(meminfo)).toEqual({ totalBytes: 12003456 * 1024, availableBytes: 8000000 * 1024, swapUsedBytes: 97148 * 1024 });
    expect(parseMeminfo("garbage")).toEqual({ totalBytes: null, availableBytes: null, swapUsedBytes: null });
    //            user nice system idle iowait irq softirq steal
    expect(cpuBusyBetween("cpu  100 0 100 700 100 0 0 0", "cpu  300 0 200 1100 200 0 0 0")).toBe(37.5);
    expect(cpuBusyBetween("cpu  1 2 3 4", "cpu  1 2 3 4")).toBeNull();
    expect(cpuBusyBetween("nonsense", "cpu  1 2 3 4 5")).toBeNull();
  });
});

describe("the schedule is repeatable", () => {
  it("gives the same steps for the same configuration", () => {
    expect(buildSchedule({ ...DEFAULT_MIX })).toEqual(buildSchedule({ ...DEFAULT_MIX }));
  });

  it("the default is 10 visitors for 10 minutes with the documented counts", () => {
    const steps = buildSchedule({ ...DEFAULT_MIX });
    expect(DEFAULT_MIX).toMatchObject({ visitors: 10, durationSeconds: 600, pollEverySeconds: 3 });
    // Visitor v starts v seconds in (10 s ramp), so later visitors fit slightly fewer steps before 600 s:
    // pages every 8 s → 75 each for visitors 0–7 and 74 for 8–9 = 748; polls every 3 s → 199,199,199,198,198,198,197,197,197,196 = 1,978;
    // saves every 45 s → 13 each = 130; 2 burst uploads each = 20.
    expect(describeSchedule(steps)).toEqual({ page: 748, poll: 1978, save: 130, upload: 20, review: 4 });
    expect(steps.every((s) => s.at >= 0 && s.at < 600)).toBe(true);
    expect([...steps].sort((a, b) => a.at - b.at).map((s) => s.at)).toEqual(steps.map((s) => s.at));
  });

  it("fires the whole upload burst at one moment and spreads the review rounds", () => {
    const steps = buildSchedule({ ...DEFAULT_MIX });
    expect(new Set(steps.filter((s) => s.kind === "upload").map((s) => s.at))).toEqual(new Set([200]));
    expect(steps.filter((s) => s.kind === "review").map((s) => s.at)).toEqual([120, 240, 360, 480]);
  });

  it("rotates each visitor through Home, the cat list and a cat profile", () => {
    const pages = buildSchedule({ ...DEFAULT_MIX, visitors: 1, durationSeconds: 48 }).filter((s) => s.kind === "page");
    expect(pages.map((s) => (s.kind === "page" ? s.page : ""))).toEqual(["home", "cats", "cat", "home", "cats", "cat"]);
  });

  it("keeps saves per account inside the app's limit of 40 in 10 minutes with two visitors per account", () => {
    const saves = buildSchedule({ ...DEFAULT_MIX }).filter((s) => s.kind === "save" && s.visitor === 0).length;
    expect(saves * 2).toBeLessThanOrEqual(40);
  });

  it("scales down for a smoke run and rejects nonsense", () => {
    expect(describeSchedule(buildSchedule({ ...DEFAULT_MIX, visitors: 2, durationSeconds: 30, reviewRounds: 1 }))).toEqual({ page: 8, poll: 17, save: 2, upload: 4, review: 1 });
    expect(() => buildSchedule({ ...DEFAULT_MIX, visitors: 0 })).toThrow();
    expect(() => buildSchedule({ ...DEFAULT_MIX, durationSeconds: Number.NaN })).toThrow();
  });
});

describe("reading the app's pages and replies", () => {
  const CAT_A = "0b0e7c1a-4a55-4c2e-9d1f-6f2b8f3a9c10", CAT_B = "7d9f2e44-1c3b-4f6a-8e2d-5a4b3c2d1e0f";

  it("finds cat ids in links, once each, in page order", () => {
    const html = `<a href="/cats/${CAT_A}">Mochi</a><a href="/cats/${CAT_B}/log">Log</a><a href="/cats/${CAT_A}">again</a><a href="/cats/new">Add</a>`;
    expect(extractCatIds(html)).toEqual([CAT_A, CAT_B]);
    expect(extractCatIds("<p>no cats</p>")).toEqual([]);
  });

  it("finds a uuid property in plain and script-escaped page data", () => {
    const html = `{"requestId":"${CAT_A}","name":"Chitra"} self.__next_f.push([1,"{\\"requestId\\":\\"${CAT_B}\\",\\"name\\":\\"Ben\\"}"])`;
    expect(extractPropIds(html, "requestId")).toEqual([CAT_A, CAT_B]);
    expect(extractPropIds(html, "photoId")).toEqual([]);
  });

  it("lists the page's script chunks", () => {
    const html = `<script src="/_next/static/chunks/0-bfzpswgeftz.js" async=""></script><link rel="stylesheet" href="/x.css"><script src="/_next/static/chunks/2mnaxth0f9m75.js?dpl=1&amp;v=2" async=""></script><script>inline()</script>`;
    expect(extractScriptUrls(html)).toEqual(["/_next/static/chunks/0-bfzpswgeftz.js", "/_next/static/chunks/2mnaxth0f9m75.js?dpl=1&v=2"]);
  });

  it("reads server action ids from a client chunk (text copied from this project's production build)", () => {
    const chunk = `,72382);var k=a.i(95187);let l=(0,k.createServerReference)("40a173520a05a31d46233bba7428a00915f4634b71",k.callServer,void 0,k.findSourceMapURL,"logCareAction");a.s(["f",0,l],42942);let m=(0,k.createServerReference)("403ee82ca6aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",k.callServer,void 0,k.findSourceMapURL,"repeatWarningShownAction");`
      + `let f=(0,e.createServerReference)("40253001ebfaf6b21c1307e11401096b123a261dfa",e.callServer,void 0,e.findSourceMapURL,"decideVerificationAction"),g=1;`;
    expect(parseServerReferences(chunk)).toEqual({
      logCareAction: "40a173520a05a31d46233bba7428a00915f4634b71",
      repeatWarningShownAction: "403ee82ca6aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      decideVerificationAction: "40253001ebfaf6b21c1307e11401096b123a261dfa",
    });
    expect(parseServerReferences("function createServerReference(a,b){}")).toEqual({});
  });

  it("reads the same ids from the build's server reference manifest", () => {
    const manifest = JSON.stringify({
      node: {
        "40a173520a05a31d46233bba7428a00915f4634b71": { workers: { "app/(app)/cats/[id]/log/page": { moduleId: 1, async: true } }, filename: "src/app/actions/care.ts", exportedName: "logCareAction" },
        "40243b78b9000000000000000000000000000000ff": { workers: {}, filename: "src/app/actions/auth.ts", exportedName: "demoSignInAction" },
      },
      edge: {}, encryptionKey: "not-used",
    });
    expect(parseServerReferenceManifest(manifest)).toEqual({ logCareAction: "40a173520a05a31d46233bba7428a00915f4634b71", demoSignInAction: "40243b78b9000000000000000000000000000000ff" });
    expect(parseServerReferenceManifest("{}")).toEqual({});
  });

  it("finds the hidden action field of the form for one demo persona", () => {
    const html = `<form action="" encType="multipart/form-data" method="POST"><input type="hidden" name="$ACTION_ID_40243b78b9aa"/><input type="hidden" name="persona" value="aisha"/><button type="submit">Continue as Aisha</button></form>`
      + `<form><input name="email"/><input type="password" name="password"/></form>`
      + `<form action="" encType="multipart/form-data" method="POST"><input type="hidden" name="$ACTION_ID_40243b78b9aa"/><input type="hidden" name="persona" value="mei"/><button>Continue as Mei</button></form>`;
    expect(findFormActionField(html, "persona", "mei")).toBe("$ACTION_ID_40243b78b9aa");
    expect(findFormActionField(html, "persona", "nobody")).toBeNull();
    expect(findFormActionField("<p>The demo is switched off here.</p>", "persona", "mei")).toBeNull();
  });

  // The bodies below were produced by the flight encoder bundled with the installed Next.js
  // (next/dist/compiled/react-server-dom-turbopack), given the same payload shape the action handler sends.
  it("reads a successful action reply", () => {
    const body = `:N1798110458312.5989\n0:{"a":"$@1","q":"","i":false,"b":"BUILDID"}\n1:D{"time":117.9624}\n1:{"ok":true,"data":{"logIds":["11111111-1111-4111-8111-111111111111"],"followUpId":null}}\n`;
    const reply = parseActionReply(body);
    expect(reply).toEqual({ kind: "result", value: { ok: true, data: { logIds: ["11111111-1111-4111-8111-111111111111"], followUpId: null } } });
    expect(asActionResult(reply.kind === "result" ? reply.value : null)).toEqual({ ok: true, data: { logIds: ["11111111-1111-4111-8111-111111111111"], followUpId: null } });
  });

  it("reads a refusal, an empty success and an escaped dollar sign", () => {
    const refused = parseActionReply(`0:{"a":"$@1","q":"","i":false,"b":"BUILDID"}\n1:{"ok":false,"code":"conflict","message":"This request was already decided"}\n`);
    expect(asActionResult(refused.kind === "result" ? refused.value : null)).toEqual({ ok: false, code: "conflict", message: "This request was already decided" });
    const empty = parseActionReply(`0:{"a":"$@1","q":"","i":false,"b":"BUILDID"}\n1:{"ok":true,"data":"$undefined"}\n`);
    expect(empty).toEqual({ kind: "result", value: { ok: true, data: undefined } });
    const dollar = parseActionReply(`0:{"a":"$@1","q":"","i":false,"b":"BUILDID"}\n1:{"ok":false,"code":"invalid","message":"$$5 is not a valid amount"}\n`);
    expect(dollar).toEqual({ kind: "result", value: { ok: false, code: "invalid", message: "$5 is not a valid amount" } });
  });

  it("copes with rows in either order, extra page rows and an inline value", () => {
    const reordered = `2:I["abc",["static/chunks/x.js"],"default"]\n1:{"ok":true,"data":{"id":"x"}}\n0:{"a":"$@1","f":[["children"]],"b":"B"}\n3:T5,hello`;
    expect(parseActionReply(reordered)).toEqual({ kind: "result", value: { ok: true, data: { id: "x" } } });
    expect(parseActionReply(`0:{"a":{"ok":true,"data":null},"b":"B"}\n`)).toEqual({ kind: "result", value: { ok: true, data: null } });
  });

  it("reports an action that threw, and anything it cannot read", () => {
    expect(parseActionReply(`0:{"a":"$@1","b":"B"}\n1:E{"digest":"1234567890"}\n`)).toEqual({ kind: "threw", detail: `{"digest":"1234567890"}` });
    expect(parseActionReply("<!DOCTYPE html><html>sign in</html>")).toEqual({ kind: "unreadable" });
    expect(parseActionReply(`0:{"a":"$@1","b":"B"}\n`)).toEqual({ kind: "unreadable" });
    expect(parseActionReply("")).toEqual({ kind: "unreadable" });
    expect(asActionResult("nope")).toBeNull();
    expect(asActionResult({ data: 1 })).toBeNull();
  });

  it("keeps a cookie jar from Set-Cookie headers", () => {
    const jar = new Map<string, string>();
    applySetCookies(jar, ["ranew_session=abc.def; Path=/; Expires=Fri, 25 Dec 2026 12:00:00 GMT; HttpOnly; Secure; SameSite=lax", "theme=dark; Path=/"]);
    expect(cookieHeader(jar)).toBe("ranew_session=abc.def; theme=dark");
    applySetCookies(jar, ["ranew_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT", "theme=light; Max-Age=0", "broken"]);
    expect(cookieHeader(jar)).toBe("");
  });
});

describe("markdown summary", () => {
  it("renders every section from a report", () => {
    const routes = aggregateByRoute([sample("GET /", 100), sample("GET /api/revision", 20), sample("ACTION logCareAction", 700)]);
    const report: LoadReport = {
      tool: "scripts/loadtest.ts", startedAt: "2026-12-24T10:00:00.000Z", finishedAt: "2026-12-24T10:12:00.000Z", target: "http://127.0.0.1:3100",
      sampledOn: "linux arm64, 2 CPUs",
      mix: { ...DEFAULT_MIX, serialUploads: 30, personas: ["aisha", "ben"], photo: "ginger_01.jpg", photoBytes: 123456 },
      schedule: { page: 750, poll: 1990, save: 130, upload: 20, review: 4 },
      setup: [{ step: "health", ok: true, detail: "200" }],
      routes,
      targets: checkTargets(routes, [{ match: /^GET \/api\/|^ACTION /, p95Ms: 500, label: "ordinary API p95 ≤ 500 ms" }]),
      identify: { first: { ms: 4200, status: "candidates" }, serialWarm: summarise([800, 900, 1000]), burst: summarise([1500, 2500]), burstOutcomes: { candidates: 2, busy: 18 }, queueWait: estimateQueueWait([1500, 2500], [800, 900, 1000]) },
      reviews: { rounds: 4, decided: 4, lostRaceAsDesigned: 4, skipped: 0, errors: 0 },
      reconciliation: { ...reconcile([{ requestId: "r1", acknowledged: true, ids: ["a"] }], new Set(["a"]), new Set(["r1"])), verifiedBy: "database query by client request id" },
      host: summariseHost([{ at: 0, totalBytes: 12 * 1073741824, availableBytes: 9 * 1073741824, swapUsedBytes: 0, cpuBusyPercent: 40, groups: [{ label: "postgres", processes: 5, rssBytes: 200 * 1048576 }], cgroups: [{ unit: "ranew-web.service", currentBytes: 1, peakBytes: 300 * 1048576, oomKills: 0 }] }]),
      warnings: ["example warning"],
      errors: [{ route: "GET /", status: 0, note: "timeout", at: 12.34 }],
    };
    const md = renderMarkdown(report);
    for (const text of [
      "# Load run — 2026-12-24T10:00:00.000Z", "10 simulated visitors for 600 s", "not a service-level guarantee",
      "| GET /api/revision | 1 | 20 ms | 20 ms | 20 ms | 0 | 0 | 200×1 |",
      "| ACTION logCareAction | ordinary API p95 ≤ 500 ms | 700 ms | missed |",
      "Serial warm requests: 3 requests, p50 900 ms, p95 1000 ms, max 1000 ms",
      "outcomes candidates×2, busy×18", "Estimated queue wait in the burst (burst time minus the serial warm p50 of 900 ms): p50 600 ms",
      "4 refused because the other moderator got there first", "Checked by: database query by client request id", "Verdict: consistent",
      "lowest available 9216 MiB", "| postgres | 5 | 200 MiB | 200 MiB |", "| ranew-web.service | 300 MiB | 0 |", "- example warning", "| 12.3 s | GET / | 0 | timeout |",
    ]) expect(md).toContain(text);
  });
});
