// The guest game, exercised against a real PostgreSQL database through the ordinary runtime role (ranew_app)
// with ordinary session tokens. The admin connection only builds fixtures and looks at rows afterwards; every
// rule is driven as a guest, a member or a moderator would drive it.
//
// The server actions read the session from a cookie. Here `next/headers` is replaced by a two-line stand-in
// that hands back whichever token the test has selected; everything behind it (session lookup, guest guard,
// answer key, database) is the real code.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GUEST_REVIEWER, guestTaskKey, guestTogether, type GuestTaskView } from "@/lib/guestGame";
import { demoSignIn, guestSignIn } from "@/server/auth";
import { closePools, withUser } from "@/server/db";
import { getCard, listCards, pilotCounts, yishunTogether } from "@/server/domain/fieldbook";
import { guestCard, guestCards, guestNewCards, guestNextDay, guestReset, guestStory, guestTaskAttempt, guestTaskOpen } from "@/server/domain/guestGame";
import { correctLog, logCare, restoreLog, revision, voidLog } from "@/server/domain/logs";
import { seedDemo } from "../../scripts/lib/seed-demo";
import { admin, closeAdmin, expectCode, uuid } from "../helpers";

let cookieToken: string | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (cookieToken ? { value: cookieToken } : undefined), set: () => undefined, delete: () => undefined }),
}));
// imported after the stand-in is registered (vi.mock is hoisted, so a plain import would work too; this keeps it obvious)
const { guestNextDayAction, guestResetAction, guestStateAction, guestTaskAnswerAction, guestTaskViewAction } = await import("@/app/actions/guestGame");
const { logCareAction } = await import("@/app/actions/care");

vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

let cats: Record<string, string>;
let nid: string;
let g1: string, g2: string, aisha: string, mei: string, omar: string;
let g1Id: string, g2Id: string;
let revisionAtStart: number | null;
let stampsAtStart: number;

const now = () => new Date();
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin().query(sql, params)).rows as T[];
const n1 = async (sql: string, params: unknown[] = []) => Number((await q<{ n: number }>(sql, params))[0].n);
const uid = async (token: string) => (await withUser(token, (tx) => tx.one<{ id: string }>("select app.uid() as id")))!.id;

/** A practice save through the same domain function the app uses. Returns the ids of the rows written. */
async function save(token: string, catId: string, over: { type?: "seen" | "fed" | "water"; seen?: boolean; requestId?: string; at?: Date } = {}) {
  const type = over.type ?? "seen";
  const rows = await withUser(token, (tx) => logCare(tx, {
    catId, requestId: over.requestId ?? uuid(), actions: [{ type }], occurredAt: over.at ?? new Date(Date.now() - 30_000), directlySeen: over.seen ?? type === "seen",
  }, now()));
  return rows.map((r) => ({ id: r.id, version: r.version }));
}
const cardRows = (guestId: string, catId?: string) =>
  q<{ cat_id: string; origin_log_id: string }>(`select cat_id, origin_log_id from public.guest_cards where guest_id = $1 ${catId ? "and cat_id = $2" : ""}`, catId ? [guestId, catId] : [guestId]);
const creditRows = (guestId: string, catId: string) =>
  q<{ seq: number; attempts: number; story_day: number; done: boolean }>(
    "select seq, attempts, story_day, completed_at is not null as done from public.guest_credits where guest_id = $1 and cat_id = $2 order by seq", [guestId, catId]);
const open = (token: string, catId: string) => withUser(token, (tx) => guestTaskOpen(tx, catId));
const attempt = (token: string, catId: string, key: string, correct: boolean) => withUser(token, (tx) => guestTaskAttempt(tx, { catId, key, correct }));
const nextDay = (token: string) => withUser(token, (tx) => guestNextDay(tx));
const story = (token: string) => withUser(token, (tx) => guestStory(tx));
const card = (token: string, catId: string) => withUser(token, (tx) => guestCard(tx, catId));
/** Complete the current task for one cat straight through the database functions (the answer key is tested through the actions below). */
async function complete(token: string, catId: string) {
  const o = await open(token, catId);
  return attempt(token, catId, o.key!, true);
}
const as = async <T>(token: string | null, fn: () => Promise<T>): Promise<T> => {
  cookieToken = token;
  try { return await fn(); } finally { cookieToken = null; }
};

beforeAll(async () => {
  const seeded = await seedDemo(process.env.RANEW_TEST_DB ?? "ranew_test", { withPhotos: false, feedCheckHour: 0 });
  cats = seeded.cats;
  nid = seeded.neighbourhoodId;
  g1 = (await guestSignIn()).token;
  g2 = (await guestSignIn()).token;
  aisha = (await demoSignIn("aisha")).token;
  mei = (await demoSignIn("mei")).token;
  omar = (await demoSignIn("omar")).token;
  g1Id = await uid(g1);
  g2Id = await uid(g2);
  revisionAtStart = await withUser(aisha, (tx) => revision(tx));
  stampsAtStart = await n1("select count(*)::int as n from public.fieldbook_stamps");
});
afterAll(async () => {
  await closePools();
  await closeAdmin();
});

describe("a guest lives for seven days at most", () => {
  it("the default session, cookie expiry and sandbox all end 168 hours from now", async () => {
    const s = await guestSignIn();
    const hours = (s.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(167.9);
    expect(hours).toBeLessThanOrEqual(168.01);
    const row = (await q<{ guest: Date; session: Date }>(
      "select g.expires_at as guest, s.expires_at as session from auth.guests g join auth.sessions s on s.user_id = g.user_id where g.user_id = $1", [await uid(s.token)]))[0];
    expect(row.guest.getTime()).toBe(s.expiresAt.getTime());   // what the cookie is set to expire at
    expect(row.session.getTime()).toBe(s.expiresAt.getTime());
    expect((await story(s.token)).expiresAt).toBe(s.expiresAt.toISOString());
  });

  it("the database refuses a longer life whatever it is asked for, and still caps live guests", async () => {
    const exp = (await q<{ exp: Date }>("select auth.create_guest(sha256($1::bytea), 100000, 300) as exp", [Buffer.from(uuid())]))[0].exp;
    const hours = (exp.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(167.9);
    expect(hours).toBeLessThanOrEqual(168.01);
    const live = await n1("select count(*)::int as n from auth.guests where expires_at > now()");
    expect((await q<{ exp: Date | null }>("select auth.create_guest(sha256($1::bytea), 168, $2) as exp", [Buffer.from(uuid()), live]))[0].exp).toBeNull();
    try {
      process.env.GUEST_TTL_HOURS = "2";
      const short = await guestSignIn();
      expect((short.expiresAt.getTime() - Date.now()) / 3_600_000).toBeLessThanOrEqual(2.01);
    } finally {
      delete process.env.GUEST_TTL_HOURS;
    }
  });
});

describe("a card comes only from the guest's own direct sandbox sighting", () => {
  it("starts empty: every demo cat can be looked at, none is met", async () => {
    expect(await withUser(g1, (tx) => guestCards(tx))).toEqual([]);
    const c = await card(g1, cats.mochi);
    expect(c).toMatchObject({ catId: cats.mochi, name: "Mochi", met: false, metOn: null, contributions: 0, pending: 0, stage: "browse", stampId: null, base: null });
    expect(await card(g1, uuid())).toBeNull();
    const milo = (await q<{ id: string }>("select id from public.cats where name = 'Milo'"))[0].id;
    expect(await card(g1, milo)).toBeNull(); // another neighbourhood's cat is not part of the guest's world
    expect(await story(g1)).toMatchObject({ day: 1, cards: 0, creditsToday: 0, credits: 0, canAdvance: false, maxDay: 30 });
  });

  it("returns exactly the columns of the member card function, in the same order", async () => {
    const sig = await q<{ guest: string; member: string }>(
      "select pg_get_function_result('api.guest_cards(uuid)'::regprocedure) as guest, pg_get_function_result('api.fieldbook_cards(uuid)'::regprocedure) as member");
    expect(sig[0].guest).toBe(sig[0].member);
  });

  it("a feed without seeing the cat, looking at a profile, or asking for a task earns nothing", async () => {
    const fed = await save(g1, cats.mochi, { type: "fed", seen: false });
    expect(await withUser(g1, (tx) => guestNewCards(tx, fed.map((r) => r.id)))).toEqual([]);
    await card(g1, cats.mochi);
    expect(await open(g1, cats.mochi)).toEqual({ seq: 1, storyDay: 1, available: false, reason: "no_card", key: null });
    await expectCode(attempt(g1, cats.mochi, guestTaskKey(cats.mochi, 1), true), "conflict"); // no card, no credit, whatever is claimed
    expect(await cardRows(g1Id)).toEqual([]);
    expect(await n1("select count(*)::int as n from public.guest_credits where guest_id = $1", [g1Id])).toBe(0);
  });

  it("a member's own sighting never makes a guest card, and a guest's never makes a member stamp", async () => {
    await withUser(aisha, (tx) => logCare(tx, { catId: cats.mochi, requestId: uuid(), actions: [{ type: "seen" }], occurredAt: now(), directlySeen: true }, now()));
    expect(await n1("select count(*)::int as n from public.guest_cards")).toBe(0);
  });

  it("the first direct sighting makes one card, anchored to that log, and the save reports it", async () => {
    const rows = await save(g1, cats.mochi);
    expect(await withUser(g1, (tx) => guestNewCards(tx, rows.map((r) => r.id)))).toEqual([{ catId: cats.mochi, name: "Mochi" }]);
    expect(await cardRows(g1Id)).toEqual([{ cat_id: cats.mochi, origin_log_id: rows[0].id }]);
    const c = await card(g1, cats.mochi);
    expect(c).toMatchObject({ met: true, stage: "met", contributions: 0, pending: 0, stampId: null, base: "met" });
    expect(c!.metOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await withUser(g1, (tx) => guestCards(tx))).map((k) => k.name)).toEqual(["Mochi"]);
  });

  it("a repeat save earns nothing more, and a retry of the first save gives the same answer", async () => {
    const requestId = uuid();
    const first = await save(g1, cats.kaya, { type: "fed", seen: true, requestId }); // "I saw the cat" while feeding is a direct sighting
    expect(await withUser(g1, (tx) => guestNewCards(tx, first.map((r) => r.id)))).toEqual([{ catId: cats.kaya, name: "Kaya" }]);
    const retry = await save(g1, cats.kaya, { type: "fed", seen: true, requestId });
    expect(retry.map((r) => r.id)).toEqual(first.map((r) => r.id));
    expect(await withUser(g1, (tx) => guestNewCards(tx, retry.map((r) => r.id)))).toEqual([{ catId: cats.kaya, name: "Kaya" }]);
    const again = await save(g1, cats.kaya);
    const backdated = await save(g1, cats.kaya, { at: new Date(Date.now() - 3 * 86_400_000) }); // an earlier time does not steal the anchor
    expect(await withUser(g1, (tx) => guestNewCards(tx, [...again, ...backdated].map((r) => r.id)))).toEqual([]);
    expect(await cardRows(g1Id, cats.kaya)).toEqual([{ cat_id: cats.kaya, origin_log_id: first[0].id }]);
    expect(await n1("select count(*)::int as n from public.guest_cards where guest_id = $1", [g1Id])).toBe(2);
  });

  it("two tabs saving at once make one card", async () => {
    const [a, b] = await Promise.all([save(g1, cats.pepper), save(g1, cats.pepper)]);
    const rows = await cardRows(g1Id, cats.pepper);
    expect(rows).toHaveLength(1);
    expect([a[0].id, b[0].id]).toContain(rows[0].origin_log_id);
  });

  it("a cat kept off the map earns no card", async () => {
    await withUser(mei, (tx) => tx.exec("select api.set_cat_map_hidden($1, true, 'Kittens nearby')", [cats.ginger]));
    try {
      const rows = await save(g1, cats.ginger);
      expect(rows).toHaveLength(1); // the practice log itself saves
      expect(await cardRows(g1Id, cats.ginger)).toEqual([]);
    } finally {
      await withUser(mei, (tx) => tx.exec("select api.set_cat_map_hidden($1, false, 'Safe again')", [cats.ginger]));
    }
  });

  it("a failure inside the card trigger never blocks saving care", async () => {
    await q("alter function app.gg_sync_card(uuid, uuid) rename to gg_sync_card_away");
    try {
      const rows = await save(g2, cats.kopi);
      expect(rows).toHaveLength(1);
      expect(await n1("select count(*)::int as n from public.care_logs where id = $1 and sandbox_owner = $2", [rows[0].id, g2Id])).toBe(1);
      expect(await cardRows(g2Id, cats.kopi)).toEqual([]);
    } finally {
      await q("alter function app.gg_sync_card_away(uuid, uuid) rename to gg_sync_card");
    }
    // and the game picks up again with the next sighting
    await save(g2, cats.kopi);
    expect(await cardRows(g2Id, cats.kopi)).toHaveLength(1);
  });
});

describe("credits: an interactive task on each of three story days", () => {
  it("a wrong attempt is counted and earns nothing; a right one completes the task once", async () => {
    const o = await open(g1, cats.mochi);
    expect(o).toEqual({ seq: 1, storyDay: 1, available: true, reason: null, key: guestTaskKey(cats.mochi, 1) });
    expect(await attempt(g1, cats.mochi, o.key!, false)).toEqual({ credited: false, seq: 1, stage: "met", attempts: 1, already: false });
    expect(await attempt(g1, cats.mochi, o.key!, false)).toMatchObject({ credited: false, stage: "met", attempts: 2 });
    expect(await creditRows(g1Id, cats.mochi)).toEqual([{ seq: 1, attempts: 2, story_day: 1, done: false }]);
    expect(await card(g1, cats.mochi)).toMatchObject({ stage: "met", contributions: 0 });
    expect(await story(g1)).toMatchObject({ creditsToday: 0, canAdvance: false });

    expect(await attempt(g1, cats.mochi, o.key!, true)).toEqual({ credited: true, seq: 1, stage: "helping", attempts: 3, already: false });
    // the same right answer again (double tap, retry, second tab): nothing more, same stage
    expect(await attempt(g1, cats.mochi, o.key!, true)).toEqual({ credited: false, seq: 1, stage: "helping", attempts: 3, already: true });
    expect(await creditRows(g1Id, cats.mochi)).toEqual([{ seq: 1, attempts: 3, story_day: 1, done: true }]);
    const c = await card(g1, cats.mochi);
    expect(c).toMatchObject({ stage: "helping", contributions: 1, met: true, base: "met" });
    expect(c!.firstHelpedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("one credit per cat per story day: the next task waits for the next day", async () => {
    expect(await open(g1, cats.mochi)).toEqual({ seq: 2, storyDay: 1, available: false, reason: "done_today", key: null });
    await expectCode(attempt(g1, cats.mochi, guestTaskKey(cats.mochi, 2), true), "conflict");
    await expectCode(attempt(g1, cats.mochi, guestTaskKey(cats.mochi, 3), true), "conflict");
    expect(await creditRows(g1Id, cats.mochi)).toHaveLength(1);
    // a different cat can still be helped on the same story day
    expect(await complete(g1, cats.kaya)).toMatchObject({ credited: true, seq: 1, stage: "helping" });
    expect(await story(g1)).toMatchObject({ day: 1, cards: 3, creditsToday: 2, credits: 2, canAdvance: true });
  });

  it("the story day moves on only after a credit, and by one", async () => {
    expect(await nextDay(g2)).toBe(1);               // g2 has a card but has completed nothing
    expect((await story(g2)).day).toBe(1);
    expect(await nextDay(g1)).toBe(2);
    expect(await nextDay(g1)).toBe(2);               // nothing completed on day 2 yet: a double tap is harmless
    expect(await story(g1)).toMatchObject({ day: 2, creditsToday: 0, canAdvance: false });
  });

  it("a stale tab cannot answer a task that is not the current one", async () => {
    const o = await open(g1, cats.mochi);
    expect(o).toMatchObject({ seq: 2, storyDay: 2, available: true, key: guestTaskKey(cats.mochi, 2) });
    await expectCode(attempt(g1, cats.mochi, guestTaskKey(cats.mochi, 3), true), "conflict");
    await expectCode(attempt(g1, cats.mochi, "gt:made-up", true), "conflict");
    // the completed first task is answered again harmlessly
    expect(await attempt(g1, cats.mochi, guestTaskKey(cats.mochi, 1), true)).toMatchObject({ credited: false, already: true, stage: "helping" });
  });

  it("three credits on three story days make a Neighbourhood Friend; a fourth is refused", async () => {
    expect(await complete(g1, cats.mochi)).toMatchObject({ credited: true, seq: 2, stage: "helping" });
    expect(await card(g1, cats.mochi)).toMatchObject({ stage: "helping", contributions: 2 });
    expect(await nextDay(g1)).toBe(3);
    expect(await complete(g1, cats.mochi)).toMatchObject({ credited: true, seq: 3, stage: "friend" });
    expect(await card(g1, cats.mochi)).toMatchObject({ stage: "friend", contributions: 3, met: true });
    expect(await creditRows(g1Id, cats.mochi)).toEqual([
      { seq: 1, attempts: 3, story_day: 1, done: true }, { seq: 2, attempts: 1, story_day: 2, done: true }, { seq: 3, attempts: 1, story_day: 3, done: true },
    ]);
    expect(await open(g1, cats.mochi)).toEqual({ seq: 3, storyDay: 3, available: false, reason: "complete", key: null });
    await expectCode(attempt(g1, cats.mochi, "gt:" + cats.mochi + ":4", true), "conflict");
    expect(await nextDay(g1)).toBe(4);
    expect(await open(g1, cats.mochi)).toMatchObject({ available: false, reason: "complete" });
    await expectCode(attempt(g1, cats.mochi, "gt:" + cats.mochi + ":4", true), "conflict");
    expect(await attempt(g1, cats.mochi, guestTaskKey(cats.mochi, 3), true)).toMatchObject({ credited: false, already: true, stage: "friend" });
    expect(await creditRows(g1Id, cats.mochi)).toHaveLength(3);
    // the guest list shows each card at its own stage
    const mine = await withUser(g1, (tx) => guestCards(tx));
    expect(mine.map((k) => `${k.name}:${k.stage}`)).toEqual(["Kaya:helping", "Mochi:friend", "Pepper:met"]);
    expect(guestTogether((await story(g1)).credits)).toMatchObject({ goal: 5, done: 5, simulated: true });
  });

  it("a wrong attempt left behind on an earlier day does not block the task later", async () => {
    // Pepper: wrong on day 4, then the day moves on because Kaya was helped, then right on day 5
    const o = await open(g1, cats.pepper);
    expect(o).toMatchObject({ seq: 1, storyDay: 4, available: true });
    await attempt(g1, cats.pepper, o.key!, false);
    await complete(g1, cats.kaya);
    expect(await nextDay(g1)).toBe(5);
    expect(await attempt(g1, cats.pepper, o.key!, true)).toMatchObject({ credited: true, seq: 1, stage: "helping", attempts: 2 });
    expect(await creditRows(g1Id, cats.pepper)).toEqual([{ seq: 1, attempts: 2, story_day: 5, done: true }]);
  });

  it("answers are rate limited so a loop cannot grow the tables", async () => {
    const g = (await guestSignIn()).token;
    const gid = await uid(g);
    await save(g, cats.oreo);
    const key = guestTaskKey(cats.oreo, 1);
    await q("insert into app.rate_events (user_id, action) select $1, 'guest_task_attempt' from generate_series(1, 119)", [gid]);
    expect(await attempt(g, cats.oreo, key, false)).toMatchObject({ attempts: 1 });
    await expectCode(attempt(g, cats.oreo, key, false), "rate_limited");
    expect(await creditRows(gid, cats.oreo)).toEqual([{ seq: 1, attempts: 1, story_day: 1, done: false }]);
  });
});

describe("the server decides whether an answer is right (the actions)", () => {
  let view: GuestTaskView;

  it("the task a guest is sent has no answer in it", async () => {
    await save(g2, cats.oreo);
    const r = await as(g2, () => guestTaskViewAction(cats.oreo));
    expect(r.ok).toBe(true);
    if (!r.ok || "unavailable" in r.data) throw new Error("expected a task");
    view = r.data;
    expect(view).toMatchObject({ key: guestTaskKey(cats.oreo, 1), seq: 1, storyDay: 1, kind: "profile_correction" });
    expect(view.evidence[0].text).toBe("Markings: Dark mask over both eyes, white muzzle and chest"); // the seeded profile, read from the database
    expect(JSON.stringify(view)).not.toMatch(/"correct"|feedback/);
    const none = await as(g2, () => guestTaskViewAction(cats.ginger));
    expect(none).toMatchObject({ ok: true, data: { unavailable: "no_card" } });
  });

  it("a wrong option gets reasoned feedback and no credit, however the request is dressed up", async () => {
    const forged = { catId: cats.oreo, key: view.key, optionId: "b", correct: true, credited: true, stage: "friend" };
    const r = await as(g2, () => guestTaskAnswerAction(forged));
    expect(r).toMatchObject({ ok: true, data: { correct: false, credited: false, stage: "met", attempts: 1 } });
    if (r.ok) {
      expect(r.data.feedback).toMatch(/^Not quite\./);
      expect(r.data.review).toBeUndefined();
    }
    const again = await as(g2, () => guestTaskAnswerAction({ catId: cats.oreo, key: view.key, optionId: "c" }));
    expect(again).toMatchObject({ ok: true, data: { correct: false, credited: false, stage: "met", attempts: 2 } });
    expect(await as(g2, () => guestTaskAnswerAction({ catId: cats.oreo, key: view.key, optionId: "z" }))).toMatchObject({ ok: false, code: "invalid" });
    expect(await as(g2, () => guestTaskAnswerAction({ catId: cats.oreo, key: guestTaskKey(cats.kopi, 1), optionId: "a" }))).toMatchObject({ ok: false, code: "invalid" });
    expect(await card(g2, cats.oreo)).toMatchObject({ stage: "met", contributions: 0 });
  });

  it("the right option earns the credit and a clearly labelled simulated review; sending it twice credits once", async () => {
    const r = await as(g2, () => guestTaskAnswerAction({ catId: cats.oreo, key: view.key, optionId: "a" }));
    expect(r).toMatchObject({ ok: true, data: { correct: true, credited: true, stage: "helping", attempts: 3, review: { by: GUEST_REVIEWER, simulated: true } } });
    if (r.ok) {
      expect(r.data.feedback).toMatch(/^Yes\./);
      expect(r.data.review!.note).toMatch(/^Simulated review:/);
    }
    const twice = await as(g2, () => guestTaskAnswerAction({ catId: cats.oreo, key: view.key, optionId: "a" }));
    expect(twice).toMatchObject({ ok: true, data: { correct: true, credited: false, stage: "helping" } });
    expect(await creditRows(g2Id, cats.oreo)).toEqual([{ seq: 1, attempts: 3, story_day: 1, done: true }]);
    // no real moderator was involved and nothing reached the member game
    expect(await n1("select count(*)::int as n from public.helper_task_submissions where member_id = $1", [g2Id])).toBe(0);
  });

  it("says why when there is nothing to answer, and moves the day only when allowed", async () => {
    expect(await as(g2, () => guestTaskViewAction(cats.oreo))).toMatchObject({ ok: true, data: { unavailable: "done_today" } });
    expect(await as(g2, () => guestTaskAnswerAction({ catId: cats.oreo, key: guestTaskKey(cats.oreo, 2), optionId: "a" })))
      .toMatchObject({ ok: false, code: "conflict", detail: "guest_task:done_today" });
    expect(await as(g2, () => guestTaskAnswerAction({ catId: cats.ginger, key: guestTaskKey(cats.ginger, 1), optionId: "a" })))
      .toMatchObject({ ok: false, code: "conflict", detail: "guest_task:no_card" });
    const moved = await as(g2, () => guestNextDayAction());
    expect(moved).toMatchObject({ ok: true, data: { day: 2, advanced: true, story: { day: 2, creditsToday: 0, canAdvance: false } } });
    expect(await as(g2, () => guestNextDayAction())).toMatchObject({ ok: true, data: { day: 2, advanced: false } });
    expect(await as(g2, () => guestTaskAnswerAction({ catId: cats.oreo, key: guestTaskKey(cats.oreo, 3), optionId: "a" })))
      .toMatchObject({ ok: false, code: "conflict", detail: "guest_task:stale" });
    const next = await as(g2, () => guestTaskViewAction(cats.oreo));
    expect(next).toMatchObject({ ok: true, data: { seq: 2, storyDay: 2, kind: "coordination" } });
    const state = await as(g2, () => guestStateAction());
    expect(state).toMatchObject({ ok: true, data: { story: { day: 2, credits: 1 }, together: { goal: 5, done: 3, simulated: true } } });
    if (state.ok) expect(state.data.cards.map((k) => `${k.name}:${k.stage}`)).toEqual(["Kopi:met", "Oreo:helping"]);
  });

  it("a guest's practice save reports the new card where a member's save reports a new stamp", async () => {
    const input = (catId: string) => ({ catId, requestId: uuid(), actions: [{ type: "seen" as const }], localTime: null, directlySeen: true });
    const first = await as(g2, () => logCareAction(input(cats.kaya)));
    expect(first).toMatchObject({ ok: true, data: { practice: true, newStamps: [{ catId: cats.kaya, name: "Kaya" }] } });
    const repeat = await as(g2, () => logCareAction(input(cats.kaya)));
    expect(repeat).toMatchObject({ ok: true, data: { practice: true, newStamps: [] } });
    const fedOnly = await as(g2, () => logCareAction({ ...input(cats.pepper), actions: [{ type: "fed" as const }], directlySeen: false }));
    expect(fedOnly).toMatchObject({ ok: true, data: { practice: true, newStamps: [] } });
    // a member's save is unchanged: Ben's first own sighting of Pepper earns his stamp, and no guest card
    const ben = (await demoSignIn("ben")).token;
    const member = await as(ben, () => logCareAction(input(cats.pepper)));
    expect(member).toMatchObject({ ok: true, data: { practice: false, newStamps: [{ catId: cats.pepper, name: "Pepper" }] } });
    expect(await n1("select count(*)::int as n from public.guest_cards k join auth.users u on u.id = k.guest_id where not u.is_guest")).toBe(0);
  });

  it("members, moderators and signed-out visitors cannot use the guest actions", async () => {
    for (const token of [aisha, mei, omar]) {
      expect(await as(token, () => guestTaskViewAction(cats.mochi))).toMatchObject({ ok: false, code: "forbidden" });
      expect(await as(token, () => guestTaskAnswerAction({ catId: cats.mochi, key: guestTaskKey(cats.mochi, 1), optionId: "b" }))).toMatchObject({ ok: false, code: "forbidden" });
      expect(await as(token, () => guestNextDayAction())).toMatchObject({ ok: false, code: "forbidden" });
      expect(await as(token, () => guestResetAction())).toMatchObject({ ok: false, code: "forbidden" });
      expect(await as(token, () => guestStateAction())).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect(await as(null, () => guestTaskViewAction(cats.mochi))).toMatchObject({ ok: false, code: "auth" });
    expect(await as(null, () => guestResetAction())).toMatchObject({ ok: false, code: "auth" });
  });

  it("with the game switched off the guest actions refuse and a practice save reports nothing", async () => {
    try {
      process.env.FIELDBOOK = "0";
      expect(await as(g2, () => guestTaskViewAction(cats.oreo))).toMatchObject({ ok: false, code: "forbidden" });
      const saved = await as(g2, () => logCareAction({ catId: cats.mochi, requestId: uuid(), actions: [{ type: "fed" as const }], localTime: null, directlySeen: false }));
      expect(saved).toMatchObject({ ok: true, data: { practice: true, newStamps: [] } });
    } finally {
      delete process.env.FIELDBOOK;
    }
  });
});

describe("isolation", () => {
  const FUNCTIONS: [string, unknown[]][] = [
    ["select * from api.guest_cards($1)", [null]],
    ["select api.guest_story()", []],
    ["select * from api.guest_new_cards($1::uuid[])", [[]]],
    ["select api.guest_task_open($1)", ["00000000-0000-4000-8000-000000000001"]],
    ["select api.guest_task_attempt($1, 'gt:x', true)", ["00000000-0000-4000-8000-000000000001"]],
    ["select api.guest_next_day()", []],
    ["select api.guest_reset()", []],
    ["select api.guest_scan_admit(6, 600, 30, 20, 60)", []],
  ];

  it("two guests never see each other's cards, credits or story", async () => {
    expect((await withUser(g1, (tx) => guestCards(tx))).map((k) => k.name)).toEqual(["Kaya", "Mochi", "Pepper"]);
    expect((await withUser(g2, (tx) => guestCards(tx))).map((k) => k.name)).toEqual(["Kaya", "Kopi", "Oreo"]);
    expect(await card(g2, cats.mochi)).toMatchObject({ met: false, stage: "browse", contributions: 0 });
    expect(await card(g1, cats.oreo)).toMatchObject({ met: false, stage: "browse", contributions: 0 });
    expect(await card(g1, cats.kaya)).toMatchObject({ stage: "helping", contributions: 2 });
    expect(await card(g2, cats.kaya)).toMatchObject({ stage: "met", contributions: 0 });
    expect((await story(g1)).day).toBe(5);
    expect((await story(g2)).day).toBe(2);
    // one guest cannot learn about another's saves, nor answer for them
    const theirs = (await cardRows(g1Id, cats.mochi))[0].origin_log_id;
    expect(await withUser(g2, (tx) => guestNewCards(tx, [theirs]))).toEqual([]);
    await expectCode(attempt(g2, cats.mochi, guestTaskKey(cats.mochi, 1), true), "conflict");
  });

  it("a member, a moderator and an anonymous caller are refused by every guest function", async () => {
    for (const [sql, params] of FUNCTIONS) {
      for (const token of [aisha, mei, omar]) await expectCode(withUser(token, (tx) => tx.rows(sql, params)), "forbidden");
      await expectCode(withUser(null, (tx) => tx.rows(sql, params)), "auth");
      await expectCode(withUser("not-a-session", (tx) => tx.rows(sql, params)), "auth");
    }
  });

  it("nobody can read or write the guest tables directly, guests included", async () => {
    for (const token of [g1, aisha, mei]) {
      for (const table of ["guest_cards", "guest_credits", "guest_story"]) {
        await expectCode(withUser(token, (tx) => tx.rows(`select * from public.${table}`)), "forbidden");
      }
      await expectCode(withUser(token, (tx) => tx.exec("insert into public.guest_story (guest_id, day) values (app.uid(), 9)")), "forbidden");
      await expectCode(withUser(token, (tx) => tx.exec("update public.guest_credits set completed_at = now()")), "forbidden");
      await expectCode(withUser(token, (tx) => tx.exec("delete from public.guest_cards")), "forbidden");
    }
    const open = await q<{ relname: string; rls: boolean; policies: number; grants: number }>(
      `select c.relname, c.relrowsecurity as rls,
              (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies,
              (select count(*)::int from information_schema.role_table_grants g
                where g.table_schema = 'public' and g.table_name = c.relname and g.grantee in ('ranew_app', 'ranew_auth', 'PUBLIC')) as grants
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname in ('guest_cards', 'guest_credits', 'guest_story') order by 1`);
    expect(open).toEqual([
      { relname: "guest_cards", rls: true, policies: 0, grants: 0 },
      { relname: "guest_credits", rls: true, policies: 0, grants: 0 },
      { relname: "guest_story", rls: true, policies: 0, grants: 0 },
    ]);
  });

  it("a guest cannot use the member game", async () => {
    expect(await withUser(g1, (tx) => listCards(tx))).toEqual([]);
    expect(await withUser(g1, (tx) => getCard(tx, cats.mochi))).toBeNull();
    expect(await withUser(g1, (tx) => yishunTogether(tx))).toBeNull();
    const task = (await q<{ id: string }>("select id from public.helper_tasks where neighbourhood_id = $1 limit 1", [nid]))[0]?.id ?? uuid();
    await expectCode(withUser(g1, (tx) => tx.exec("select api.helper_task_claim($1)", [task])), "forbidden");
    await expectCode(withUser(g1, (tx) => tx.exec("select api.helper_task_submit($1, $2, 'I looked at the photos', now())", [task, uuid()])), "forbidden");
    await expectCode(withUser(g1, (tx) => tx.exec("select api.helper_task_create($1, 'profile_detail', 'Confirm one profile detail', null, null, true)", [cats.mochi])), "forbidden");
    await expectCode(withUser(g1, (tx) => tx.exec("select api.fieldbook_set_hidden(true)")), "forbidden");
    await expectCode(withUser(g1, (tx) => tx.exec("select api.fieldbook_remove_stamp($1)", [cats.mochi])), "forbidden");
    await expectCode(withUser(g1, (tx) => tx.exec("select api.helper_task_metrics(28)")), "forbidden");
    expect(await withUser(g1, (tx) => tx.rows("select 1 from public.fieldbook_stamps"))).toEqual([]);
    expect(await withUser(g1, (tx) => tx.rows("select 1 from public.helper_tasks"))).toEqual([]);
  });

  it("nothing a guest did reached a member table, a metric, the weekly list or the revision counter", async () => {
    const guests = "(select id from auth.users where is_guest)";
    expect(await n1(`select count(*)::int as n from public.fieldbook_stamps where member_id in ${guests}`)).toBe(0);
    expect(await n1(`select count(*)::int as n from public.helper_task_submissions where member_id in ${guests} or reviewer_id in ${guests}`)).toBe(0);
    expect(await n1(`select count(*)::int as n from public.helper_task_events where actor_id in ${guests}`)).toBe(0);
    expect(await n1(`select count(*)::int as n from public.helper_tasks where created_by in ${guests} or claimed_by in ${guests}`)).toBe(0);
    expect(await n1(`select count(*)::int as n from public.metric_events where user_id in ${guests}`)).toBe(0);
    expect(await n1(`select count(*)::int as n from public.audit_events where actor_id in ${guests}`)).toBe(0);
    expect(await n1(`select count(*)::int as n from public.memberships where user_id in ${guests}`)).toBe(0);
    // the only stamps made while this file ran are the two members' own (Aisha's and Ben's sightings above)
    expect(await n1("select count(*)::int as n from public.fieldbook_stamps")).toBeLessThanOrEqual(stampsAtStart + 2);
    // every sandbox log is private to its guest
    expect(await n1("select count(*)::int as n from public.care_logs l join auth.users u on u.id = l.author_id where u.is_guest and l.sandbox_owner is distinct from l.author_id")).toBe(0);
    // members' reads show nothing of it: no card for a cat a guest befriended, the same weekly counts, the same pilot counts
    const before = await withUser(mei, (tx) => pilotCounts(tx));
    const weekBefore = await withUser(aisha, (tx) => yishunTogether(tx));
    const cardBefore = await withUser(aisha, (tx) => getCard(tx, cats.kopi));
    const albumBefore = await withUser(aisha, (tx) => listCards(tx));
    const g = (await guestSignIn()).token;
    await save(g, cats.kopi);
    await complete(g, cats.kopi);
    expect(await withUser(mei, (tx) => pilotCounts(tx))).toEqual(before);
    expect(await withUser(aisha, (tx) => yishunTogether(tx))).toEqual(weekBefore);
    expect(await withUser(aisha, (tx) => getCard(tx, cats.kopi))).toEqual(cardBefore);
    expect(await withUser(aisha, (tx) => listCards(tx))).toEqual(albumBefore);
    expect((await withUser(mei, (tx) => tx.rows("select 1 from public.care_logs where sandbox_owner is not null"))).length).toBe(0);
  });

  it("the revision counter moved only for the members' own saves", async () => {
    // Aisha's and Ben's real sightings, plus hiding and showing Ginger, are shared changes. Guest activity is not.
    const before = await withUser(aisha, (tx) => revision(tx));
    const g = (await guestSignIn()).token;
    const rows = await save(g, cats.mochi);
    await complete(g, cats.mochi);
    await withUser(g, (tx) => voidLog(tx, rows[0].id, rows[0].version, "Logged by mistake"));
    await withUser(g, (tx) => guestReset(tx));
    expect(await withUser(aisha, (tx) => revision(tx))).toBe(before);
    expect(before).toBeGreaterThan(revisionAtStart ?? 0);
  });
});

describe("voiding or correcting the sighting behind a card", () => {
  let g: string, gid: string;
  beforeAll(async () => {
    g = (await guestSignIn()).token;
    gid = await uid(g);
  });

  it("with no other sighting, the card and its credits go; saving a sighting again starts a fresh card", async () => {
    const [l1] = await save(g, cats.oreo);
    await complete(g, cats.oreo);
    expect(await card(g, cats.oreo)).toMatchObject({ stage: "helping", contributions: 1 });
    await withUser(g, (tx) => voidLog(tx, l1.id, l1.version, "Logged by mistake"));
    expect(await cardRows(gid, cats.oreo)).toEqual([]);
    expect(await creditRows(gid, cats.oreo)).toEqual([]);
    expect(await card(g, cats.oreo)).toMatchObject({ met: false, stage: "browse", contributions: 0 });
    expect(await open(g, cats.oreo)).toMatchObject({ available: false, reason: "no_card" });
    // restoring the log brings a card back, without the credits that went with the old one
    const v = (await q<{ version: number }>("select version from public.care_logs where id = $1", [l1.id]))[0].version;
    await withUser(g, (tx) => restoreLog(tx, l1.id, v));
    expect(await cardRows(gid, cats.oreo)).toEqual([{ cat_id: cats.oreo, origin_log_id: l1.id }]);
    expect(await card(g, cats.oreo)).toMatchObject({ met: true, stage: "met", contributions: 0 });
  });

  it("with another qualifying sighting, the card re-anchors to it and keeps its credits", async () => {
    const [first] = await save(g, cats.kaya, { type: "fed", seen: true, at: new Date(Date.now() - 3_600_000) });
    const [second] = await save(g, cats.kaya, { at: new Date(Date.now() - 1_800_000) });
    await save(g, cats.kaya, { type: "fed", seen: false });               // a feed without a sighting never qualifies
    expect((await cardRows(gid, cats.kaya))[0].origin_log_id).toBe(first.id);
    await complete(g, cats.kaya);
    // corrected: "I did not actually see the cat" on the feed that anchored the card
    await withUser(g, (tx) => correctLog(tx, first.id, first.version, { directlySeen: false }, "Did not see the cat"));
    expect(await cardRows(gid, cats.kaya)).toEqual([{ cat_id: cats.kaya, origin_log_id: second.id }]);
    expect(await card(g, cats.kaya)).toMatchObject({ met: true, stage: "helping", contributions: 1 });
    expect(await withUser(g, (tx) => guestNewCards(tx, [second.id]))).toEqual([{ catId: cats.kaya, name: "Kaya" }]);
    // and when that one is voided too, nothing is left to stand on
    await withUser(g, (tx) => voidLog(tx, second.id, second.version, "Logged by mistake"));
    expect(await cardRows(gid, cats.kaya)).toEqual([]);
    expect(await creditRows(gid, cats.kaya)).toEqual([]);
  });

  it("a log moved to a different cat takes the card with it", async () => {
    const [l] = await save(g, cats.pepper);
    await complete(g, cats.pepper);
    expect(await cardRows(gid, cats.pepper)).toHaveLength(1);
    // fixture: the row is re-pointed the way a profile merge re-points logs (guests themselves cannot change a log's cat)
    await q("update public.care_logs set cat_id = $2 where id = $1", [l.id, cats.kopi]);
    expect(await cardRows(gid, cats.pepper)).toEqual([]);
    expect(await creditRows(gid, cats.pepper)).toEqual([]);
    expect(await cardRows(gid, cats.kopi)).toEqual([{ cat_id: cats.kopi, origin_log_id: l.id }]);
  });
});

describe("reset and expiry", () => {
  it("reset clears that guest's tasks, cards, story and practice logs, and nobody else's", async () => {
    const sharedBefore = await n1("select count(*)::int as n from public.care_logs where sandbox_owner is null");
    const g2Before = { cards: (await cardRows(g2Id)).length, logs: await n1("select count(*)::int as n from public.care_logs where sandbox_owner = $1", [g2Id]), day: (await story(g2)).day };
    expect(g2Before.cards).toBeGreaterThan(0);
    expect(await n1("select count(*)::int as n from public.care_logs where sandbox_owner = $1", [g1Id])).toBeGreaterThan(0);

    expect(await as(g1, () => guestResetAction())).toEqual({ ok: true, data: undefined });
    const left = (await q(
      `select (select count(*) from public.guest_cards where guest_id = $1)::int as cards,
              (select count(*) from public.guest_credits where guest_id = $1)::int as credits,
              (select count(*) from public.guest_story where guest_id = $1)::int as story,
              (select count(*) from public.care_logs where sandbox_owner = $1 or author_id = $1)::int as logs`, [g1Id]))[0];
    expect(left).toEqual({ cards: 0, credits: 0, story: 0, logs: 0 });
    expect(await story(g1)).toMatchObject({ day: 1, cards: 0, credits: 0, creditsToday: 0, canAdvance: false });
    expect(await withUser(g1, (tx) => guestCards(tx))).toEqual([]);

    expect((await cardRows(g2Id)).length).toBe(g2Before.cards);
    expect(await n1("select count(*)::int as n from public.care_logs where sandbox_owner = $1", [g2Id])).toBe(g2Before.logs);
    expect((await story(g2)).day).toBe(g2Before.day);
    expect(await n1("select count(*)::int as n from public.care_logs where sandbox_owner is null")).toBe(sharedBefore);
    // the guest is still signed in and can play again from a blank walkthrough
    const rows = await save(g1, cats.mochi);
    expect(await withUser(g1, (tx) => guestNewCards(tx, rows.map((r) => r.id)))).toEqual([{ catId: cats.mochi, name: "Mochi" }]);
    expect(await open(g1, cats.mochi)).toMatchObject({ seq: 1, storyDay: 1, available: true });
  });

  it("expiry removes the guest and everything that was theirs", async () => {
    const g = (await guestSignIn()).token;
    const gid = await uid(g);
    await save(g, cats.mochi);
    await save(g, cats.kaya);
    await complete(g, cats.mochi);
    await nextDay(g);
    await attempt(g, cats.kaya, guestTaskKey(cats.kaya, 1), false);
    const count = async () => (await q(
      `select (select count(*) from auth.users where id = $1)::int as users,
              (select count(*) from auth.guests where user_id = $1)::int as guests,
              (select count(*) from auth.sessions where user_id = $1)::int as sessions,
              (select count(*) from public.guest_cards where guest_id = $1)::int as cards,
              (select count(*) from public.guest_credits where guest_id = $1)::int as credits,
              (select count(*) from public.guest_story where guest_id = $1)::int as story,
              (select count(*) from public.care_logs where sandbox_owner = $1)::int as logs`, [gid]))[0];
    expect(await count()).toEqual({ users: 1, guests: 1, sessions: 1, cards: 2, credits: 2, story: 1, logs: 2 });
    const others = await n1("select count(*)::int as n from public.guest_cards where guest_id <> $1", [gid]);

    await q("update auth.guests set expires_at = now() - interval '1 minute' where user_id = $1", [gid]);
    // already past its time: the game refuses before the purge has even run
    await expectCode(withUser(g, (tx) => guestStory(tx)), "forbidden");
    await q("select * from auth.purge_expired()");
    expect(await count()).toEqual({ users: 0, guests: 0, sessions: 0, cards: 0, credits: 0, story: 0, logs: 0 });
    expect(await n1("select count(*)::int as n from public.guest_cards where guest_id <> $1", [gid])).toBe(others);
    await expectCode(withUser(g, (tx) => guestStory(tx)), "auth");
  });
});
