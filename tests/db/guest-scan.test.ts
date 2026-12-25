// Guest "Scan a photo" and "Try a sample": who is let in, what is compared, and that nothing is kept.
//
// THIS IS NOT A RECOGNITION TEST. The one call that leaves the server for the inference worker, `analyseImage`,
// is replaced below by a stand-in that returns a made-up vector, and the reference vectors are made up too.
// Everything else is the real code: the route handlers, the session and origin checks, the admission limits,
// the image re-encoding, the database scoping of the comparison, and the storage layer. How well the encoder
// tells cats apart is measured elsewhere (eval/reid), never here.
//
// `next/headers` is replaced by a stand-in that hands back whichever session token the test has selected.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GUEST_SAMPLES } from "@/lib/guestGame";
import type { AiResult, ImageAnalysis } from "@/server/ai/worker";
import { demoSignIn, guestSignIn } from "@/server/auth";
import { closePools, withUser } from "@/server/db";
import { guestScanLimits, guestScanStatus } from "@/server/game/guestScan";
import { deleteObject } from "@/server/storage";
import { seedDemo } from "../../scripts/lib/seed-demo";
import { scanJpeg } from "../exif";
import { admin, closeAdmin, uuid } from "../helpers";

type Analysis = AiResult<ImageAnalysis>;
const stub = vi.hoisted(() => ({ run: null as null | ((jpeg: Buffer) => Promise<unknown>) }));
vi.mock("@/server/ai/worker", async (original) => ({
  ...(await original<typeof import("@/server/ai/worker")>()),
  analyseImage: (jpeg: Buffer) => stub.run!(jpeg), // the narrowest seam: only the network call to the worker is replaced
}));
let cookieToken: string | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (cookieToken ? { value: cookieToken } : undefined), set: () => undefined, delete: () => undefined }),
}));
const { POST: scan } = await import("@/app/api/identify/route");
const { POST: sample, GET: sampleImage } = await import("@/app/api/identify/example/[key]/route");

vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

const MODEL = "test-encoder@1";
const DIMS = 16;
const unit = (i: number) => Array.from({ length: DIMS }, (_, k) => (k === i ? 1 : 0));
const mix = (i: number, j: number, a: number) => unit(i).map((x, k) => x * a + unit(j)[k] * Math.sqrt(1 - a * a));
const found = (vector: number[], over: Partial<ImageAnalysis> = {}): Analysis =>
  ({ ok: true, ms: 7, model: MODEL, data: { cats: 1, people: 0, objects: ["cat"], usedCrop: false, catBoxes: [], embedding: { model: MODEL, vector }, ...over } });

const FIXTURE = readFileSync(path.join(process.cwd(), "tests", "fixtures", "gps-tagged.jpg"));
const FILE_NAME = "IMG_4411_block_123_void_deck.jpg";
const STORAGE = path.resolve(process.cwd(), process.env.STORAGE_DIR!);

let cats: Record<string, string>;
let users: Record<string, string>;
let nid: string, otherNid: string;
let aisha: string;
const refs: Record<string, string> = {};
/** What the stand-in was handed: a copy taken at the time, and the very buffer (to see it overwritten afterwards). */
const calls: { copy: Buffer; live: Buffer }[] = [];
let answer: () => Analysis = () => found(unit(0));
let hold: Promise<void> | null = null;
let entered: (() => void) | null = null;

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin().query(sql, params)).rows as T[];
const uid = async (token: string) => (await withUser(token, (tx) => tx.one<{ id: string }>("select app.uid() as id")))!.id;
const newGuest = async () => (await guestSignIn()).token;

function files(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else out.push(p);
  }
  return out;
}
type Counted = "photos" | "embeddings" | "care_logs" | "guest_cards" | "guest_credits" | "guest_story" | "stamps" | "metrics" | "audit" | "ai_runs" | "scan_events";
type Footprint = Record<Counted | "objects", number>;
/** Everything a scan could conceivably leave behind. */
async function footprint(): Promise<Footprint> {
  const row = (await q<Record<Counted, number>>(
    `select (select count(*) from public.photos)::int as photos,
            (select count(*) from public.photo_embeddings)::int as embeddings,
            (select count(*) from public.care_logs)::int as care_logs,
            (select count(*) from public.guest_cards)::int as guest_cards,
            (select count(*) from public.guest_credits)::int as guest_credits,
            (select count(*) from public.guest_story)::int as guest_story,
            (select count(*) from public.fieldbook_stamps)::int as stamps,
            (select count(*) from public.metric_events)::int as metrics,
            (select count(*) from public.audit_events)::int as audit,
            (select count(*) from public.ai_runs)::int as ai_runs,
            (select count(*) from app.rate_events where action = 'guest_scan')::int as scan_events`))[0];
  return { ...row, objects: files(STORAGE).length };
}
const kept = (f: Footprint): Footprint => ({ ...f, ai_runs: 0, scan_events: 0 });

function upload(bytes: Buffer, o: { fields?: Record<string, string>; headers?: Record<string, string>; signal?: AbortSignal; length?: number | null } = {}) {
  const form = new FormData();
  form.set("photo", new File([new Uint8Array(bytes)], FILE_NAME, { type: "image/jpeg" }));
  for (const [k, v] of Object.entries(o.fields ?? {})) form.set(k, v);
  const headers: Record<string, string> = { host: "localhost:3000", origin: "http://localhost:3000", "sec-fetch-site": "same-origin", ...o.headers };
  if (o.length !== null) headers["content-length"] = String(o.length ?? bytes.length + 512);
  return new Request("http://localhost:3000/api/identify", { method: "POST", body: form, headers, signal: o.signal });
}
async function as<T>(token: string | null, fn: () => Promise<T>): Promise<T> {
  cookieToken = token;
  try { return await fn(); } finally { cookieToken = null; }
}
type Body = Record<string, unknown> & { status?: string; reason?: string; error?: { code: string; message: string }; candidates?: { catId: string; name: string; matchedPhotoId: string }[]; similar?: unknown[] };
async function send(token: string | null, req: Request): Promise<{ http: number; body: Body }> {
  // the cookie stand-in is read at the start of the handler; keep it selected until the handler has answered
  const res = await as(token, () => scan(req));
  return { http: res.status, body: (await res.json()) as Body };
}
const trySample = async (token: string | null, key: string) => {
  const req = new Request(`http://localhost:3000/api/identify/example/${key}`, { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000" } });
  const res = await as(token, () => sample(req, { params: Promise.resolve({ key }) }));
  return { http: res.status, body: (await res.json()) as Body };
};

async function addReference(key: string, catId: string, neighbourhood: string, owner: string, vector: number[]) {
  const id = uuid();
  await q(
    `insert into public.photos (id, neighbourhood_id, owner_id, cat_id, purpose, visibility, is_reference, object_key, thumb_key, width, height, bytes, reviewed_by_owner)
     values ($1, $2, $3, $4, 'gallery', 'neighbourhood', true, $5, $6, 800, 600, 1000, true)`, [id, neighbourhood, owner, catId, `p/${id}`, `t/${id}`]);
  await q("insert into public.photo_embeddings (photo_id, neighbourhood_id, model_version, dims, embedding, state) values ($1, $2, $3, $4, $5, 'ready')", [id, neighbourhood, MODEL, vector.length, vector]);
  refs[key] = id;
}
const ENV = ["GUEST_SCAN", "GUEST_SCAN_PER_10MIN", "GUEST_SCAN_PER_DAY", "GUEST_SCAN_SHARED_PER_MIN", "GUEST_SCAN_CONCURRENCY"];

beforeAll(async () => {
  const seeded = await seedDemo(process.env.RANEW_TEST_DB ?? "ranew_test", { withPhotos: false, feedCheckHour: 0 });
  ({ cats, users } = seeded);
  nid = seeded.neighbourhoodId;
  otherNid = seeded.otherNeighbourhoodId;
  aisha = (await demoSignIn("aisha")).token;
  // The demo gallery: Mochi and Kaya. Another neighbourhood holds a cat whose reference is IDENTICAL to the query used below.
  await addReference("mochi", cats.mochi, nid, users.aisha, mix(0, 1, 0.95));
  await addReference("kaya", cats.kaya, nid, users.aisha, unit(3));
  await addReference("milo", cats.milo, otherNid, users.omar, unit(0));
  stub.run = async (jpeg) => {
    calls.push({ copy: Buffer.from(jpeg), live: jpeg });
    entered?.();
    if (hold) await hold;
    return answer();
  };
});
afterEach(async () => {
  for (const k of ENV) delete process.env[k];
  answer = () => found(unit(0));
  hold = null;
  entered = null;
  calls.length = 0;
  // each test starts with the shared guest allowance unused
  await q("delete from app.rate_events where action in ('guest_scan', 'identify')");
});
afterAll(async () => {
  // the member uploads below keep a private temporary copy, as they always have; tidy those files away
  for (const r of await q<{ object_key: string; thumb_key: string }>("select object_key, thumb_key from public.photos where purpose = 'identify'")) {
    await deleteObject(r.object_key).catch(() => {});
    await deleteObject(r.thumb_key).catch(() => {});
  }
  await closePools();
  await closeAdmin();
});

describe("a guest's own photo", () => {
  it("is compared with the demo gallery only, answered with scope 'demo', and nothing about it is kept", async () => {
    const g = await newGuest();
    const before = await footprint();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const logs = vi.spyOn(console, "log").mockImplementation(() => {});
    const warns = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { http, body } = await send(g, upload(FIXTURE));
    const printed = JSON.stringify([errors.mock.calls, logs.mock.calls, warns.mock.calls]);
    for (const s of [errors, logs, warns]) s.mockRestore();

    expect(http).toBe(200);
    expect(body).toMatchObject({ status: "candidates", scope: "demo", photoId: null, canSave: false, reason: null });
    expect(typeof body.ms).toBe("number");
    // Milo's reference is identical to the query and would win outright if another neighbourhood were ever compared
    expect(body.candidates!.map((c) => c.name)).toEqual(["Mochi"]);
    expect(body.candidates![0]).toMatchObject({ catId: cats.mochi, matchedPhotoId: refs.mochi, band: "possible" });
    expect(body.trace).toMatchObject({ scope: "own-neighbourhood", referencesInScope: 2, referencesCompared: 2, catsCompared: 2, model: MODEL, dims: DIMS });
    expect(JSON.stringify(body)).not.toContain(cats.milo);
    expect(JSON.stringify(body)).not.toContain(refs.milo);
    // no vector, score, file name or storage key in the answer, and nothing printed
    expect(JSON.stringify(body)).not.toMatch(/vector|embedding|similarity|score|object_key|IMG_4411|void_deck|0\.95/);
    expect(printed).not.toMatch(/IMG_4411|void_deck|JFIF|vector/);

    const after = await footprint();
    expect(kept(after)).toEqual(kept(before)); // no photo, embedding, stored object, log, card, stamp, metric or audit row
    // what is recorded: one timestamp for the limits, and one outcome line with no content and no user on it
    expect(after.scan_events).toBe(before.scan_events + 1);
    expect(after.ai_runs).toBe(before.ai_runs + 1);
    const run = (await q("select * from public.ai_runs order by id desc limit 1"))[0];
    expect(Object.keys(run).sort()).toEqual(["at", "id", "latency_ms", "model", "neighbourhood_id", "outcome", "provider", "task"]);
    expect(run).toMatchObject({ task: "identify", provider: "local-worker", model: MODEL, outcome: "ok", neighbourhood_id: nid });
    expect(await q("select 1 from public.photos where owner_id = $1", [await uid(g)])).toEqual([]);
  });

  it("reaches the encoder re-encoded, with location and camera metadata gone, and is overwritten afterwards", async () => {
    const original = scanJpeg(FIXTURE);
    expect(original.hasGps).toBe(true); // the fixture really carries a location
    const { http } = await send(await newGuest(), upload(FIXTURE));
    expect(http).toBe(200);
    expect(calls).toHaveLength(1);
    const seen = scanJpeg(calls[0].copy);
    expect(seen).toMatchObject({ hasExif: false, hasGps: false, lat: null, lon: null, hasXmp: false, make: null });
    expect(calls[0].copy.equals(FIXTURE)).toBe(false);
    expect(calls[0].copy.readUInt16BE(0)).toBe(0xffd8);
    // the buffer handed to the encoder holds no pixels once the request is over
    expect(calls[0].live.every((b) => b === 0)).toBe(true);
  });

  it("finding a possible match does not collect a card or log a sighting: only the guest's own save does that", async () => {
    const g = await newGuest();
    const gid = await uid(g);
    for (const a of [() => found(unit(0)), () => found(unit(7)), () => found(unit(0), { cats: 0 }), (): Analysis => ({ ok: false, reason: "busy", ms: 3 })]) {
      answer = a;
      expect((await send(g, upload(FIXTURE))).http).toBe(200);
    }
    expect(await q("select 1 from public.guest_cards where guest_id = $1", [gid])).toEqual([]);
    expect(await q("select 1 from public.care_logs where author_id = $1 or sandbox_owner = $1", [gid])).toEqual([]);
  });

  it("says so honestly when nothing matches, when there is no cat, and when the matcher cannot run", async () => {
    const g = await newGuest();
    const before = await footprint();
    answer = () => found(unit(7)); // unlike every reference
    const none = await send(g, upload(FIXTURE));
    expect(none.body).toMatchObject({ status: "no_match", scope: "demo", photoId: null, canSave: false, candidates: [] });
    expect((none.body.similar as { name: string }[]).map((s) => s.name).sort()).toEqual(["Kaya", "Mochi"]); // demo cats only, labelled by the screen as not a match
    answer = () => found(unit(0), { cats: 0 });
    expect((await send(g, upload(FIXTURE))).body).toMatchObject({ status: "no_cat", scope: "demo", candidates: [], similar: [] });
    answer = () => found(unit(0), { cats: 1, people: 1 });
    expect((await send(g, upload(FIXTURE))).body).toMatchObject({ status: "candidates", scope: "demo", photoId: null, canSave: false, warnings: expect.arrayContaining(["person"]) });
    answer = () => ({ ok: false, reason: "timeout", ms: 40_000 });
    expect((await send(g, upload(FIXTURE))).body).toMatchObject({ status: "unavailable", reason: "timeout", scope: "demo", candidates: [] });
    expect(kept(await footprint())).toEqual(kept(before));
  });

  it("a file that is not an image, an oversized upload and an upload with no declared size are refused before the encoder", async () => {
    const g = await newGuest();
    const before = await footprint();
    const notImage = await send(g, upload(Buffer.from("this is not a photograph".repeat(40))));
    expect(notImage.http).toBe(422);
    expect(notImage.body.error!.code).toBe("invalid");
    const huge = await send(g, upload(FIXTURE, { length: 9 * 1024 * 1024 }));
    expect(huge).toMatchObject({ http: 422, body: { error: { code: "invalid" } } });
    expect((await send(g, upload(FIXTURE, { length: null }))).http).toBe(422);
    expect((await send(g, upload(FIXTURE, { fields: { pick: "{not json" } }))).http).toBe(422);
    expect(calls).toHaveLength(0);
    expect(kept(await footprint())).toEqual(kept(before));
    // a failed scan gives its place back
    expect((await send(g, upload(FIXTURE))).http).toBe(200);
  });

  it("needs a session and the app's own origin", async () => {
    expect(await send(null, upload(FIXTURE))).toMatchObject({ http: 401, body: { error: { code: "auth" } } });
    const g = await newGuest();
    expect((await send(g, upload(FIXTURE, { headers: { origin: "https://elsewhere.example" } }))).http).toBe(403);
    expect((await send(g, upload(FIXTURE, { headers: { "sec-fetch-site": "cross-site" } }))).http).toBe(403);
    expect(calls).toHaveLength(0);
    expect((await q<{ n: number }>("select count(*)::int as n from app.rate_events where action = 'guest_scan'"))[0].n).toBe(0);
  });

  it("a cancelled scan answers 'cancelled' and leaves nothing: no sighting, no card, no stored photo", async () => {
    const g = await newGuest();
    const gid = await uid(g);
    const before = await footprint();
    // cancelled before the upload was read
    const gone = new AbortController();
    gone.abort();
    const early = await send(g, upload(FIXTURE, { signal: gone.signal }));
    expect(early).toMatchObject({ http: 499, body: { reason: "cancelled" } });
    expect(calls).toHaveLength(0);
    // cancelled while the encoder was working: its answer is discarded, nothing is compared
    const leaving = new AbortController();
    let letGo!: () => void;
    hold = new Promise((r) => (letGo = r));
    const started = new Promise<void>((r) => (entered = r));
    const pending = send(g, upload(FIXTURE, { signal: leaving.signal }));
    await started;
    leaving.abort();
    letGo();
    expect(await pending).toMatchObject({ http: 499, body: { reason: "cancelled" } });
    expect(calls).toHaveLength(1);
    expect(calls[0].live.every((b) => b === 0)).toBe(true);
    const after = await footprint();
    expect({ ...kept(after), ai_runs: after.ai_runs }).toEqual({ ...kept(before), ai_runs: before.ai_runs }); // not even an outcome line
    expect(await q("select 1 from public.guest_cards where guest_id = $1", [gid])).toEqual([]);
    expect(await q("select 1 from public.care_logs where author_id = $1", [gid])).toEqual([]);
    hold = null;
    expect((await send(g, upload(FIXTURE))).http).toBe(200); // and the place was given back
  });
});

describe("limits", () => {
  it("defaults: six scans in ten minutes and thirty a day for one guest; twenty a minute and one at a time for all guests", () => {
    expect(guestScanLimits()).toEqual({ per10min: 6, perDay: 30, sharedPerMin: 20, concurrency: 1 });
  });

  it("one guest's limit: the next scan is refused with guest_scan_rate, before the upload is read; other guests are unaffected", async () => {
    process.env.GUEST_SCAN_PER_10MIN = "2";
    const g = await newGuest();
    expect((await send(g, upload(FIXTURE))).http).toBe(200);
    expect((await send(g, upload(FIXTURE))).http).toBe(200);
    const before = await footprint();
    const third = await send(g, upload(FIXTURE));
    expect(third.http).toBe(429);
    expect(third.body).toMatchObject({ reason: "guest_scan_rate", error: { code: "rate_limited" } });
    expect(third.body.error!.message).toMatch(/Try a sample, or pick a cat from the list\.$/);
    expect(calls).toHaveLength(2);
    expect(await footprint()).toEqual(before); // a refusal is not counted and records nothing
    expect((await send(await newGuest(), upload(FIXTURE))).http).toBe(200);
    // samples and the list still work for the guest who is over the limit
    expect((await trySample(g, "a")).http).toBe(200);
  });

  it("the daily limit counts scans older than ten minutes too", async () => {
    const g = await newGuest();
    await q("insert into app.rate_events (user_id, action, at) select $1, 'guest_scan', now() - interval '3 hours' from generate_series(1, 30)", [await uid(g)]);
    expect(await send(g, upload(FIXTURE))).toMatchObject({ http: 429, body: { reason: "guest_scan_rate" } });
    await q("update app.rate_events set at = now() - interval '25 hours' where action = 'guest_scan'");
    expect((await send(g, upload(FIXTURE))).http).toBe(200);
  });

  it("guests share a fixed allowance; when it is used up a guest is told the matcher is busy and a member is still served", async () => {
    process.env.GUEST_SCAN_SHARED_PER_MIN = "2";
    expect((await send(await newGuest(), upload(FIXTURE))).http).toBe(200);
    expect((await send(await newGuest(), upload(FIXTURE))).http).toBe(200);
    const third = await send(await newGuest(), upload(FIXTURE));
    expect(third.http).toBe(503);
    expect(third.body).toMatchObject({ reason: "guest_scan_busy", error: { code: "unavailable" } });
    expect(calls).toHaveLength(2);
    const member = await send(aisha, upload(FIXTURE));
    expect(member.http).toBe(200);
    expect(member.body).toMatchObject({ status: "candidates", canSave: true });
    expect(member.body.scope).toBeUndefined();
    expect(typeof member.body.photoId).toBe("string"); // a caretaker's upload is handled as before
  });

  it("one guest scan runs at a time: a second guest is turned away at once while a member's photo goes through", async () => {
    let letGo!: () => void;
    hold = new Promise((r) => (letGo = r));
    const started = new Promise<void>((r) => (entered = r));
    const g1 = await newGuest(), g2 = await newGuest();
    const first = send(g1, upload(FIXTURE));
    await started;
    entered = null;
    const second = await send(g2, upload(FIXTURE));
    expect(second).toMatchObject({ http: 503, body: { reason: "guest_scan_busy" } });
    // the member is not counted against the guest slot (the encoder stand-in is still holding the guest's call)
    const member = send(aisha, upload(FIXTURE));
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    letGo();
    expect((await first).http).toBe(200);
    expect((await member).http).toBe(200);
    hold = null;
    expect((await send(g2, upload(FIXTURE))).http).toBe(200);
    // the refused attempt was not charged to the second guest
    expect((await q<{ n: number }>("select count(*)::int as n from app.rate_events where action = 'guest_scan' and user_id = $1", [await uid(g2)]))[0].n).toBe(1);
  });

  it("members and moderators cannot spend the guests' allowance, and a guest cannot dodge it by calling the database", async () => {
    await expect(withUser(aisha, (tx) => tx.one("select api.guest_scan_admit(6, 600, 30, 20, 60) as a"))).rejects.toMatchObject({ code: "forbidden" });
    const g = await newGuest();
    // asking for absurd limits changes nothing about what was already counted
    const a = await withUser(g, (tx) => tx.one<{ a: string }>("select api.guest_scan_admit(1, 600, 30, 20, 60) as a"));
    const b = await withUser(g, (tx) => tx.one<{ a: string }>("select api.guest_scan_admit(1, 600, 30, 20, 60) as a"));
    expect([a!.a, b!.a]).toEqual(["ok", "rate"]);
    await expect(withUser(g, (tx) => tx.exec("delete from app.rate_events"))).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("GUEST_SCAN=0", () => {
  it("refuses a guest's upload with guest_scan_off, without touching the encoder, while samples and members carry on", async () => {
    process.env.GUEST_SCAN = "0";
    expect(guestScanStatus()).toEqual({ upload: false, reason: "guest_scan_off" });
    const g = await newGuest();
    const before = await footprint();
    const off = await send(g, upload(FIXTURE));
    expect(off.http).toBe(403);
    expect(off.body).toMatchObject({ reason: "guest_scan_off", error: { code: "forbidden" } });
    expect(off.body.error!.message).toMatch(/Try a sample, or pick a cat from the list\.$/);
    expect(calls).toHaveLength(0);
    expect(await footprint()).toEqual(before);

    const s = await trySample(g, "a");
    expect(s.http).toBe(200);
    expect(s.body).toMatchObject({ scope: "demo", photoId: null, canSave: false, sample: { key: "a", kind: "known" } });
    expect(calls).toHaveLength(1);
    expect((await send(aisha, upload(FIXTURE))).http).toBe(200);
  });

  it("is on unless switched off, and says why the upload is not offered", () => {
    const worker = process.env.WORKER_URL;
    try {
      process.env.WORKER_URL = "http://127.0.0.1:9";
      expect(guestScanStatus()).toEqual({ upload: true, reason: "on" });
      delete process.env.WORKER_URL;
      expect(guestScanStatus()).toEqual({ upload: false, reason: "recognition_off" });
    } finally {
      if (worker === undefined) delete process.env.WORKER_URL;
      else process.env.WORKER_URL = worker;
    }
  });
});

describe("try a sample", () => {
  it("runs each of the five labelled samples through the same pipeline, tells the screen which kind it was, and keeps nothing", async () => {
    const g = await newGuest();
    const before = await footprint();
    for (const s of GUEST_SAMPLES) {
      const r = await trySample(g, s.key);
      expect(r.http, s.key).toBe(200);
      expect(r.body).toMatchObject({ scope: "demo", photoId: null, canSave: false, sample: { key: s.key, kind: s.kind, kindLabel: s.kindLabel } });
      // the result is whatever the pipeline said (here: the stand-in's answer), never a prepared outcome per sample
      expect(r.body.status).toBe("candidates");
    }
    expect(calls).toHaveLength(5);
    for (const c of calls) {
      expect(scanJpeg(c.copy)).toMatchObject({ hasExif: false, hasGps: false });
      expect(c.live.every((b) => b === 0)).toBe(true);
    }
    expect(new Set(calls.map((c) => c.copy.length)).size).toBeGreaterThan(1); // five different photographs really were read
    const after = await footprint();
    expect({ ...kept(after) }).toEqual({ ...kept(before) });
    expect(after.scan_events).toBe(before.scan_events); // samples do not use up a guest's own-photo allowance
    expect((await trySample(g, "zz")).http).toBe(404);
    expect((await trySample(null, "a")).http).toBe(401);
  });

  it("a member can try them too, without the demo scope; the picture itself is served re-encoded", async () => {
    const m = await trySample(aisha, "d");
    expect(m.body).toMatchObject({ photoId: null, sample: { key: "d", kind: "lookalike" } });
    expect(m.body.scope).toBeUndefined();
    const res = await as(await newGuest(), () => sampleImage(new Request("http://localhost:3000/api/identify/example/e"), { params: Promise.resolve({ key: "e" }) }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(scanJpeg(Buffer.from(await res.arrayBuffer()))).toMatchObject({ hasExif: false, hasGps: false });
  });
});
