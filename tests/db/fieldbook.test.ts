// Ranew Fieldbook, exercised against a real PostgreSQL database through the ordinary runtime role (ranew_app)
// with ordinary session tokens. The admin connection is used only to build fixtures (people, cats, and moving a
// request's timestamps into the past) and to look at rows afterwards; every rule is driven as a signed-in person.
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closePools } from "@/server/db";
import { baseMark, stageFor, weekWindow } from "@/lib/fieldbook";
import { localDateKey, startOfLocalDay } from "@/lib/time";
import {
  cardHistory, cardSummary, claimTask, closeTask, createTask, fieldbookState, freshStamp, getCard, getTask, invalidateApproval, invalidateStamp,
  listCards, listTasks, newStampsForLogs, pendingReviewCount, pilotCounts, postcards, recentStamps, releaseTask, removeOwnStamp,
  reopenTask, restoreStamp, reviewQueue, reviewSubmission, setFieldbookEnabled, setFieldbookHidden, submitTask, taskSubmissions,
  yishunTogether,
} from "@/server/domain/fieldbook";
import { correctLog, logCare, restoreLog, voidLog } from "@/server/domain/logs";
import { mergeCats } from "@/server/domain/moderation";
import { openFollowUp } from "@/server/domain/followups";
import { admin, as, closeAdmin, expectCode, makeCat, makeUser, uuid, type TestUser } from "../helpers";
import { seedDemo } from "../../scripts/lib/seed-demo";
import { seedFieldbook } from "../../scripts/lib/seed-fieldbook";

// Generous, because creating a neighbourhood or flipping its switch is slow on a loaded machine (see hood()).
// The rules themselves answer in milliseconds; "what it costs" at the end of this file measures that.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

const TZ = "Asia/Singapore";
const HOUR = 3_600_000;
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest();
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin().query(sql, params)).rows as T[];
const n1 = async (sql: string, params: unknown[] = []) => Number((await q<{ n: number }>(sql, params))[0].n);

let nb: { id: string; zoneId: string };
let other: { id: string; zoneId: string };
let modA: TestUser, modB: TestUser, outsider: TestUser;
let serial = 0;

/** A fresh neighbourhood, written in one statement: every write to that table re-reads the server's whole
 *  time-zone list (an older trigger), which takes seconds on a busy Windows machine. */
async function hood(enabled = true) {
  const id = (await q<{ id: string }>(
    "insert into public.neighbourhoods (name, time_zone, is_demo, fieldbook_enabled) values ($1, $2, false, $3) returning id",
    [`Test ${randomBytes(3).toString("hex")}`, TZ, enabled]))[0].id;
  const zoneId = (await q<{ id: string }>("insert into public.zones (neighbourhood_id, name) values ($1, 'Central green') returning id", [id]))[0].id;
  return { id, zoneId };
}
const member = (nid = nb.id) => makeUser({ nid });
const cat = (name?: string, nid = nb.id, by = modA.id) => makeCat(nid, by, name ?? `Cat ${++serial}`);

/** A real care save through the same domain function the app uses. Returns the ids of the rows written. */
async function log(u: TestUser, catId: string, over: { type?: "seen" | "fed" | "water" | "groomed" | "vet"; seen?: boolean; requestId?: string; at?: Date; source?: "manual" | "smart_text" } = {}) {
  const type = over.type ?? "seen";
  const rows = await as(u, (tx) => logCare(tx, {
    catId, requestId: over.requestId ?? uuid(), actions: [{ type }], occurredAt: over.at ?? new Date(Date.now() - 60_000),
    directlySeen: over.seen ?? type === "seen", source: over.source ?? "manual",
  }));
  return rows.map((r) => r.id);
}
const card = (u: TestUser, catId: string) => as(u, (tx) => getCard(tx, catId));
const stamps = (u: TestUser, catId?: string) =>
  q<{ id: string; status: string; cat_id: string; origin_log_id: string }>(
    `select id, status, cat_id, origin_log_id from public.fieldbook_stamps where member_id = $1 ${catId ? "and cat_id = $2" : ""} order by created_at`,
    catId ? [u.id, catId] : [u.id]);

async function request(mod: TestUser, catId: string, over: { kind?: "profile_detail" | "care_check" | "duplicate_review"; title?: string; assignee?: string | null; createdAt?: Date } = {}) {
  const id = await as(mod, (tx) => createTask(tx, {
    catId, kind: over.kind ?? "profile_detail", title: over.title ?? `Confirm one profile detail, request ${++serial}`,
    detail: "Look at the shared photos and say what you can tell.", assigneeId: over.assignee ?? null, confirmEveryday: true,
  }));
  if (over.createdAt) {
    await q("update public.helper_tasks set created_at = $2 where id = $1", [id, over.createdAt]);
    await q("update public.helper_task_events set at = $2 where task_id = $1", [id, over.createdAt]);
  }
  return id;
}
/** Fixture only: pretend the request was picked up earlier, so an occurrence in the past is a legitimate one. */
async function claimedSince(taskId: string, at: Date) {
  await q("update public.helper_tasks set created_at = least(created_at, $2::timestamptz - interval '1 hour'), claimed_at = $2 where id = $1", [taskId, at]);
  await q("update public.helper_task_events set at = $2::timestamptz - interval '1 hour' where task_id = $1 and action = 'created'", [taskId, at]);
  await q("update public.helper_task_events set at = $2 where task_id = $1 and action = 'claimed'", [taskId, at]);
}
/** The whole legitimate path: a moderator asks, a different member does it, a different moderator approves. */
async function help(m: TestUser, catId: string, occurredAt: Date | null, over: { creator?: TestUser; reviewer?: TestUser; approve?: boolean; kind?: "profile_detail" | "care_check" | "duplicate_review" } = {}) {
  const taskId = await request(over.creator ?? modA, catId, { kind: over.kind });
  await as(m, (tx) => claimTask(tx, taskId));
  if (occurredAt) await claimedSince(taskId, new Date(occurredAt.getTime() - 6 * HOUR));
  const submissionId = await as(m, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "Checked the photos, the detail reads as recorded.", occurredAt }));
  if (over.approve !== false) await as(over.reviewer ?? modB, (tx) => reviewSubmission(tx, submissionId, true, null));
  return { taskId, submissionId };
}
const daysAgo = (d: number, base = new Date()) => new Date(base.getTime() - d * 24 * HOUR);

beforeAll(async () => {
  nb = await hood();
  other = await hood();
  modA = await makeUser({ nid: nb.id, role: "moderator" });
  modB = await makeUser({ nid: nb.id, role: "moderator", verification: "verified" });
  outsider = await makeUser({ nid: other.id, role: "moderator" });
});
beforeEach(async () => {
  await q("delete from app.rate_events"); // each test starts inside its rate limits; the limits have their own tests below
});
afterAll(async () => {
  await closePools();
  await closeAdmin();
});

describe("first hello: the stamp for a first saved direct sighting", () => {
  it("a first sighting stamps the card once; a repeat sighting adds nothing", async () => {
    const u = await member(), c = await cat("Ginger");
    expect(await card(u, c)).toMatchObject({ stage: "browse", met: false, base: null });
    const ids = await log(u, c);
    expect(await as(u, (tx) => newStampsForLogs(tx, ids))).toEqual([{ catId: c, name: "Ginger" }]);
    const first = await card(u, c);
    expect(first).toMatchObject({ stage: "met", met: true, base: "met", contributions: 0 });
    expect(first!.metOn).toBe(localDateKey(new Date(Date.now() - 60_000), TZ));

    const again = await log(u, c);
    expect(await as(u, (tx) => newStampsForLogs(tx, again))).toEqual([]);   // no second celebration
    expect(await stamps(u, c)).toHaveLength(1);
    expect((await stamps(u, c))[0].origin_log_id).toBe(ids[0]);
    expect(await card(u, c)).toMatchObject({ stage: "met", contributions: 0 });
  });

  it("identifying by hand, by search or by a typed sentence is the same: any saved Seen log counts once", async () => {
    const a = await member(), b = await member(), c = await cat();
    await log(a, c, { source: "manual" });
    await log(b, c, { source: "smart_text" });
    expect((await card(a, c))!.stage).toBe("met");
    expect((await card(b, c))!.stage).toBe("met");
    // nothing is created for somebody who only looked at the profile (or turned a suggested match down)
    const looker = await member();
    expect(await card(looker, c)).toMatchObject({ stage: "browse", met: false });
    expect(await stamps(looker)).toHaveLength(0);
  });

  it("food left without seeing the cat earns nothing, however often", async () => {
    const u = await member(), c = await cat();
    for (let i = 0; i < 4; i++) await log(u, c, { type: "fed", seen: false });
    expect(await stamps(u)).toHaveLength(0);
    expect(await card(u, c)).toMatchObject({ stage: "browse", met: false, contributions: 0 });
    expect(await as(u, (tx) => listCards(tx))).toEqual([]);
  });

  it("repeated feeds, water, grooming and vet logs never move a card past the first hello", async () => {
    const u = await member(), c = await cat();
    await log(u, c, { type: "fed", seen: true });                          // saw the cat while feeding: that is a direct sighting
    for (const type of ["fed", "fed", "water", "groomed", "vet", "seen", "seen"] as const) await log(u, c, { type, seen: true });
    expect(await stamps(u, c)).toHaveLength(1);
    expect(await card(u, c)).toMatchObject({ stage: "met", contributions: 0 });
    expect(await n1("select count(*)::int as n from public.helper_task_submissions where member_id = $1", [u.id])).toBe(0);
  });

  it("a retry with the same request id, and two tabs saving at once, end with exactly one stamp", async () => {
    const u = await member(), c = await cat();
    const requestId = uuid();
    const [x, y] = await Promise.all([log(u, c, { requestId }), log(u, c, { requestId })]);   // offline retry / double tap
    expect(x).toEqual(y);
    expect(await n1("select count(*)::int as n from public.care_logs where author_id = $1", [u.id])).toBe(1);
    expect(await stamps(u, c)).toHaveLength(1);
    expect(await as(u, (tx) => newStampsForLogs(tx, x))).toHaveLength(1);                     // the retry still gets its answer

    const v = await member(), d = await cat();
    const [p, r] = await Promise.all([log(v, d), log(v, d)]);                                 // two tabs, two different saves
    expect(await n1("select count(*)::int as n from public.care_logs where author_id = $1", [v.id])).toBe(2);
    expect(await stamps(v, d)).toHaveLength(1);
    const told = [...(await as(v, (tx) => newStampsForLogs(tx, p))), ...(await as(v, (tx) => newStampsForLogs(tx, r)))];
    expect(told).toHaveLength(1);                                                             // only one tab is told
  });

  it("seeded history never counts as a sighting", async () => {
    const u = await member(), c = await cat();
    await q(
      `insert into public.care_logs (neighbourhood_id, cat_id, author_id, client_request_id, event_type, occurred_at, recorded_at, directly_seen, source)
       values ($1, $2, $3, $4, 'seen', now() - interval '1 day', now(), true, 'seed')`, [nb.id, c, u.id, uuid()]);
    expect(await stamps(u)).toHaveLength(0);
    expect((await card(u, c))!.stage).toBe("browse");
  });

  it("voiding the sighting takes the stamp away; restoring it, or another real sighting, brings it back", async () => {
    const u = await member(), c = await cat();
    const [first] = await log(u, c, { at: new Date(Date.now() - 5 * HOUR) });
    expect((await card(u, c))!.met).toBe(true);
    await as(u, (tx) => voidLog(tx, first, 1, "Wrong cat, sorry"));
    expect(await card(u, c)).toMatchObject({ met: false, stage: "browse" });
    expect((await stamps(u, c))[0].status).toBe("origin_voided");
    expect((await as(u, (tx) => cardHistory(tx, c))).map((h) => h.kind)).toEqual(["stamp_origin_voided"]);
    await as(u, (tx) => restoreLog(tx, first, 2));
    expect((await card(u, c))!.met).toBe(true);

    // with a second sighting on record, voiding the first one moves the stamp to the second instead
    const [second] = await log(u, c, { at: new Date(Date.now() - 2 * HOUR) });
    await as(u, (tx) => voidLog(tx, first, 3, "Wrong cat after all"));
    const s = await stamps(u, c);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ status: "valid", origin_log_id: second });
    // a correction that says "I did not actually see the cat" removes it too
    const v = await member();
    const [fed] = await log(v, c, { type: "fed", seen: true });
    expect((await card(v, c))!.met).toBe(true);
    await as(v, (tx) => correctLog(tx, fed, 1, { directlySeen: false }, "Left food, did not see the cat"));
    expect((await card(v, c))!.met).toBe(false);
  });

  it("a member can take their own stamp off, and only a sighting saved afterwards earns it again", async () => {
    const u = await member(), c = await cat();
    await log(u, c);
    await as(u, (tx) => removeOwnStamp(tx, c));
    expect(await card(u, c)).toMatchObject({ met: false, stage: "browse" });
    expect(await n1("select count(*)::int as n from public.care_logs where author_id = $1 and voided_at is null", [u.id])).toBe(1); // the care log stays
    await expectCode(as(u, (tx) => removeOwnStamp(tx, c)), "not_found");
    const someoneElse = await member();
    await expectCode(as(someoneElse, (tx) => removeOwnStamp(tx, c)), "not_found");
    await new Promise((r) => setTimeout(r, 30));
    const ids = await log(u, c);
    expect((await card(u, c))!.met).toBe(true);
    expect(await as(u, (tx) => newStampsForLogs(tx, ids))).toHaveLength(1);
  });

  it("a moderator can invalidate a made-up stamp with a reason; it stays gone until a moderator restores it", async () => {
    const u = await member(), c = await cat();
    await log(u, c);
    const [s] = await stamps(u, c);
    await expectCode(as(u, (tx) => invalidateStamp(tx, s.id, "I changed my mind")), "forbidden");
    await expectCode(as(modA, (tx) => invalidateStamp(tx, s.id, " ")), "invalid");
    await expectCode(as(outsider, (tx) => invalidateStamp(tx, s.id, "Not my neighbourhood")), "not_found");
    expect((await as(modA, (tx) => recentStamps(tx))).some((x) => x.id === s.id)).toBe(true);
    expect(await as(u, (tx) => recentStamps(tx))).toEqual([]);                     // members never see the review list
    await as(modA, (tx) => invalidateStamp(tx, s.id, "Sighting could not have been in person"));
    expect((await card(u, c))!.met).toBe(false);
    await log(u, c);                                                               // logging again does not bring it back
    expect((await card(u, c))!.met).toBe(false);
    const h = await as(u, (tx) => cardHistory(tx, c));
    expect(h[0]).toMatchObject({ kind: "stamp_invalidated", reason: "Sighting could not have been in person" });
    expect(await n1("select count(*)::int as n from public.audit_events where action = 'fieldbook.stamp_invalidated' and subject_id = $1 and actor_id = $2", [s.id, modA.id])).toBe(1);
    await as(modB, (tx) => restoreStamp(tx, s.id, "Checked with the member"));
    expect((await card(u, c))!.met).toBe(true);
  });

  it("limits how many first sightings one person can collect in a day, without ever blocking the care log", async () => {
    const u = await member();
    const cats: string[] = [];
    for (let i = 0; i < 9; i++) cats.push(await cat());
    for (const c of cats) await log(u, c);
    expect(await n1("select count(*)::int as n from public.care_logs where author_id = $1", [u.id])).toBe(9);  // every log saved
    expect(await stamps(u)).toHaveLength(8);
    expect((await card(u, cats[8]))!.met).toBe(false);
    await q("delete from app.rate_events");                                         // the window passes
    await log(u, cats[8]);
    expect((await card(u, cats[8]))!.met).toBe(true);
  });
});

describe("first hello: identification is only a suggestion", () => {
  it("an identification that was rejected, or confirmed but never saved, earns nothing: only the saved sighting does", async () => {
    const u = await member(), c = await cat("Ginger");
    for (const name of ["identify_started", "identify_candidates", "identify_none_of_these", "identify_no_match", "identify_confirmed"]) {
      await as(u, (tx) => tx.exec("select api.track($1)", [name]));
    }
    expect(await stamps(u)).toHaveLength(0);
    expect(await card(u, c)).toMatchObject({ stage: "browse", met: false });
    expect(await as(u, (tx) => listCards(tx))).toEqual([]);
    const ids = await log(u, c);                                                       // the explicit save is the only thing that counts
    expect(await as(u, (tx) => newStampsForLogs(tx, ids))).toEqual([{ catId: c, name: "Ginger" }]);
  });
});

describe("first hello: the moment after the save", () => {
  it("the page a save lands on can ask whether that save was the first hello, and only that save says yes", async () => {
    const u = await member(), w = await member(), c = await cat("Ginger"), d = await cat("Pepper");
    expect(await as(u, (tx) => freshStamp(tx, c))).toBeNull();                         // a query string alone conjures nothing
    await log(u, c, { type: "fed", seen: false });
    expect(await as(u, (tx) => freshStamp(tx, c))).toBeNull();                         // food left, cat not seen
    await log(u, c);
    expect(await as(u, (tx) => freshStamp(tx, c))).toEqual({ catId: c, name: "Ginger" });
    expect(await as(u, (tx) => freshStamp(tx, d))).toBeNull();                         // another cat
    expect(await as(w, (tx) => freshStamp(tx, c))).toBeNull();                         // another member
    expect(await as(null, (tx) => freshStamp(tx, c))).toBeNull();                      // signed out
    // the next save for the same cat is not a first hello: no second celebration
    await log(u, c, { type: "fed", seen: true });
    expect(await as(u, (tx) => freshStamp(tx, c))).toBeNull();
    // an old stamp is not fresh
    await log(w, c);
    expect(await as(w, (tx) => freshStamp(tx, c))).toEqual({ catId: c, name: "Ginger" });
    await q("update public.fieldbook_stamps set created_at = now() - interval '10 minutes' where member_id = $1", [w.id]);
    expect(await as(w, (tx) => freshStamp(tx, c))).toBeNull();
  });

  it("stays quiet when the same save raised a concern, when the member hid Fieldbook, and for a cat kept off the map", async () => {
    const u = await member(), h = await member(), c = await cat("Ginger"), hiddenCat = await cat("Shy one");
    const ids = await log(u, c);
    await as(u, (tx) => openFollowUp(tx, { catId: c, category: "not_eating", note: "Left the food untouched", originLogId: ids[0] }));
    expect(await as(u, (tx) => freshStamp(tx, c))).toBeNull();
    await log(h, c);
    await as(h, (tx) => setFieldbookHidden(tx, true));
    expect(await as(h, (tx) => freshStamp(tx, c))).toBeNull();
    await as(h, (tx) => setFieldbookHidden(tx, false));
    expect(await as(h, (tx) => freshStamp(tx, c))).toEqual({ catId: c, name: "Ginger" });
    await q("update public.cats set map_hidden = true where id = $1", [hiddenCat]);
    await log(h, hiddenCat);
    expect(await as(h, (tx) => freshStamp(tx, hiddenCat))).toBeNull();
  });
});

describe("guests and other neighbourhoods", () => {
  it("a guest's practice log earns nothing and guests cannot use any Fieldbook function", async () => {
    let demo = (await q<{ id: string }>("select id from public.neighbourhoods where slug = 'demo-yishun'"))[0]?.id;
    demo ??= (await q<{ id: string }>("insert into public.neighbourhoods (name, slug, time_zone, is_demo) values ('Yishun', 'demo-yishun', $1, true) returning id", [TZ]))[0].id;
    await q("update public.neighbourhoods set fieldbook_enabled = true where id = $1", [demo]);
    const host = await makeUser({ nid: demo, role: "moderator" });
    const c = await makeCat(demo, host.id, "Practice cat");
    const token = randomBytes(32).toString("base64url");
    await q("select auth.create_guest($1, 2, 100000)", [sha(token)]);
    const guestId = (await q<{ user_id: string }>("select user_id from auth.sessions where token_hash = $1", [sha(token)]))[0].user_id;
    const guest: TestUser = { id: guestId, token, name: "Guest" };

    const ids = await log(guest, c);                                               // the sandbox save itself works
    expect(await n1("select count(*)::int as n from public.care_logs where sandbox_owner = $1", [guestId])).toBe(1);
    expect(await n1("select count(*)::int as n from public.fieldbook_stamps where member_id = $1", [guestId])).toBe(0);
    expect(await as(guest, (tx) => newStampsForLogs(tx, ids))).toEqual([]);
    expect(await as(guest, (tx) => fieldbookState(tx))).toMatchObject({ active: false, isGuest: true });
    expect(await as(guest, (tx) => listCards(tx))).toEqual([]);
    expect(await as(guest, (tx) => getCard(tx, c))).toBeNull();
    expect(await as(guest, (tx) => cardSummary(tx, c))).toBeNull();
    expect(await as(guest, (tx) => cardHistory(tx, c))).toEqual([]);
    expect(await as(guest, (tx) => yishunTogether(tx))).toBeNull();                // and never raises inside the Home read
    expect(await as(guest, (tx) => postcards(tx))).toEqual([]);
    expect(await as(guest, (tx) => listTasks(tx))).toEqual({ active: [], finished: [] });

    const taskId = await request(host, c);
    await expectCode(as(guest, (tx) => claimTask(tx, taskId)), "forbidden");
    await expectCode(as(guest, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "Looks right to me", occurredAt: null })), "forbidden");
    await expectCode(as(guest, (tx) => releaseTask(tx, taskId)), "forbidden");
    await expectCode(as(guest, (tx) => createTask(tx, { catId: c, kind: "profile_detail", title: "A request from a guest", detail: null, assigneeId: null, confirmEveryday: true })), "forbidden");
    await expectCode(as(guest, (tx) => setFieldbookHidden(tx, true)), "forbidden");
    await expectCode(as(guest, (tx) => setFieldbookEnabled(tx, false, "guest")), "forbidden");
    await expectCode(as(guest, (tx) => removeOwnStamp(tx, c)), "forbidden");
    await expectCode(as(guest, (tx) => pilotCounts(tx)), "forbidden");
    for (const t of ["fieldbook_stamps", "helper_tasks", "helper_task_submissions", "helper_task_events", "fieldbook_weeks", "fieldbook_week_tasks"]) {
      expect((await as(guest, (tx) => tx.rows(`select 1 from public.${t}`))).length, t).toBe(0);
    }
    expect(await getTaskStatus(taskId)).toBe("open");
  });

  it("nobody outside the neighbourhood can see or touch anything, and signed-out callers get nothing", async () => {
    const u = await member(), c = await cat();
    await log(u, c);
    const { taskId, submissionId } = await help(u, c, null, { approve: false });
    expect(await as(outsider, (tx) => getCard(tx, c))).toBeNull();
    expect(await as(outsider, (tx) => listCards(tx))).toEqual([]);
    expect(await as(outsider, (tx) => getTask(tx, taskId))).toBeNull();
    expect((await as(outsider, (tx) => reviewQueue(tx))).length).toBe(0);
    await expectCode(as(outsider, (tx) => reviewSubmission(tx, submissionId, true, null)), "not_found");
    await expectCode(as(outsider, (tx) => claimTask(tx, taskId)), "not_found");
    await expectCode(as(outsider, (tx) => closeTask(tx, taskId, "Not ours")), "not_found");
    await expectCode(as(outsider, (tx) => createTask(tx, { catId: c, kind: "profile_detail", title: "Across the fence request", detail: null, assigneeId: null, confirmEveryday: true })), "not_found");
    for (const t of ["fieldbook_stamps", "helper_tasks", "helper_task_submissions", "helper_task_events"]) {
      expect((await as(outsider, (tx) => tx.rows(`select 1 from public.${t} where neighbourhood_id = $1`, [nb.id]))).length, t).toBe(0);
    }
    expect(await as(null, (tx) => listCards(tx))).toEqual([]);
    expect(await as(null, (tx) => yishunTogether(tx))).toBeNull();
    await expectCode(as(null, (tx) => claimTask(tx, taskId)), "auth");
    // another member of the same neighbourhood sees the request, but never someone else's stamp or answer
    const neighbour = await member();
    expect(await as(neighbour, (tx) => getTask(tx, taskId))).not.toBeNull();
    expect(await as(neighbour, (tx) => taskSubmissions(tx, taskId))).toEqual([]);
    expect((await as(neighbour, (tx) => tx.rows("select 1 from public.fieldbook_stamps"))).length).toBe(0);
  });

  it("the runtime role cannot write any Fieldbook table directly, so a stage, a reviewer or a stamp cannot be forged", async () => {
    const u = await member(), c = await cat();
    const [logId] = await log(u, c, { type: "fed", seen: false });
    const { taskId, submissionId } = await help(u, c, null, { approve: false });
    const attempts: [string, unknown[]][] = [
      ["insert into public.fieldbook_stamps (neighbourhood_id, member_id, cat_id, filed_cat_id, origin_log_id, met_at) values (app.nid(), app.uid(), $1, $1, $2, now())", [c, logId]],
      ["update public.helper_task_submissions set status = 'approved', reviewer_id = $2, reviewed_at = now() where id = $1", [submissionId, modB.id]],
      ["update public.helper_tasks set status = 'done' where id = $1", [taskId]],
      ["insert into public.helper_tasks (neighbourhood_id, cat_id, filed_cat_id, kind, title, created_by) values (app.nid(), $1, $1, 'profile_detail', 'A request I wrote for myself', app.uid())", [c]],
      ["insert into public.fieldbook_weeks (neighbourhood_id, week_start, cutoff_at, postcard_unlocked_at) values (app.nid(), current_date, now(), now())", []],
      ["update public.neighbourhoods set fieldbook_enabled = false", []],
      ["delete from public.fieldbook_stamps", []],
      ["select app.fb_sync_stamp($1, $2)", [u.id, c]],
      ["select app.fb_week_ensure(app.nid(), now() + interval '30 days')", []],
    ];
    for (const [sql, params] of attempts) await expect(as(u, (tx) => tx.exec(sql, params)), sql).rejects.toThrow();
    expect((await card(u, c))!.stage).toBe("browse");
  });
});

describe("helper requests: ask, pick up, answer, independent review", () => {
  it("only a moderator can ask, must confirm it is an everyday need, and unsafe text is refused", async () => {
    const u = await member(), c = await cat();
    const input = { catId: c, kind: "profile_detail" as const, title: "Confirm the colour of the tail tip", detail: null, assigneeId: null, confirmEveryday: true };
    await expectCode(as(u, (tx) => createTask(tx, input)), "forbidden");
    await expectCode(as(modA, (tx) => createTask(tx, { ...input, confirmEveryday: false })), "invalid");
    await expectCode(as(modA, (tx) => createTask(tx, { ...input, title: "Short" })), "invalid");
    await expectCode(as(modA, (tx) => createTask(tx, { ...input, assigneeId: modA.id })), "forbidden");
    for (const bad of ["Call me on 9123 4567 about the tail", "Meet at Blk 123 to check the tail", "Check near 1.42950, 103.83530 please", "Find out who kicked the food bowl"]) {
      const e = await expectCode(as(modA, (tx) => createTask(tx, { ...input, title: bad })), "invalid");
      expect((e as unknown as { detail: string }).detail).toMatch(/^unsafe_text:/);
    }
    const id = await as(modA, (tx) => createTask(tx, input));
    expect(await as(u, (tx) => getTask(tx, id))).toMatchObject({ status: "open", kind: "profile_detail", createdBy: modA.id });
    expect(await n1("select count(*)::int as n from public.audit_events where action = 'helper_task.created' and subject_id = $1", [id])).toBe(1);
    // creating a request earns the moderator nothing
    expect(await card(modA, c)).toMatchObject({ stage: "browse", contributions: 0, pending: 0 });
  });

  it("the full path: claim earns nothing, a submitted answer earns nothing, an independent approval earns one step", async () => {
    const u = await member(), c = await cat("Kaya");
    const taskId = await request(modA, c);
    await expectCode(as(modA, (tx) => claimTask(tx, taskId)), "forbidden");                       // never the person who asked
    await as(u, (tx) => claimTask(tx, taskId));
    await as(u, (tx) => claimTask(tx, taskId));                                                   // double tap is harmless
    const rival = await member();
    await expectCode(as(rival, (tx) => claimTask(tx, taskId)), "conflict");
    await expectCode(as(rival, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "I did not pick this up", occurredAt: null })), "conflict");
    expect((await card(u, c))!.stage).toBe("browse");                                             // a claim is not a contribution

    await expectCode(as(u, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "Email me at someone@example.com", occurredAt: null })), "invalid");
    const requestId = uuid();
    const sid = await as(u, (tx) => submitTask(tx, { taskId, requestId, answer: "The tail tip is white in all four photos.", occurredAt: null }));
    expect(await as(u, (tx) => submitTask(tx, { taskId, requestId, answer: "The tail tip is white in all four photos.", occurredAt: null }))).toBe(sid);
    await expectCode(as(u, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "Sending it twice from another tab", occurredAt: null })), "conflict");
    expect(await n1("select count(*)::int as n from public.helper_task_submissions where task_id = $1", [taskId])).toBe(1);
    expect(await card(u, c)).toMatchObject({ stage: "browse", pending: 1, contributions: 0 });     // waiting is not earning
    expect((await as(u, (tx) => cardHistory(tx, c))).map((h) => h.kind)).toEqual(["task_pending"]);
    expect((await as(u, (tx) => listCards(tx))).map((x) => [x.catId, x.stage, x.pending])).toEqual([[c, "browse", 1]]);

    await expectCode(as(u, (tx) => reviewSubmission(tx, sid, true, null)), "forbidden");           // members cannot review
    expect(await as(modB, (tx) => pendingReviewCount(tx))).toBeGreaterThan(0);
    expect((await as(modB, (tx) => reviewQueue(tx))).map((r) => r.submission.id)).toContain(sid);
    await as(modB, (tx) => reviewSubmission(tx, sid, true, null));
    const done = await card(u, c);
    expect(done).toMatchObject({ stage: "helping", base: "introduced", met: false, contributions: 1, pending: 0 });
    const h = await as(u, (tx) => cardHistory(tx, c));
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ kind: "task_approved", counted: true, taskKind: "profile_detail" });
    const row = (await q<{ reviewer_id: string; status: string; reviewed_at: Date; occurred_at: Date; rule_version: number }>(
      "select reviewer_id, status, reviewed_at, occurred_at, rule_version from public.helper_task_submissions where id = $1", [sid]))[0];
    expect(row).toMatchObject({ reviewer_id: modB.id, status: "approved", rule_version: 1 });
    expect(row.reviewed_at.getTime()).toBeGreaterThanOrEqual(row.occurred_at.getTime());           // approval time is kept apart from when it happened
    expect((await q<{ action: string; to_status: string }>("select action, to_status from public.helper_task_events where task_id = $1 order by at, id", [taskId]))
      .map((e) => `${e.action}>${e.to_status}`)).toEqual(["created>open", "claimed>claimed", "submitted>submitted", "approved>done"]);
  });

  it("a rejection needs a reason, earns nothing, and hands the request back to be fixed", async () => {
    const u = await member(), c = await cat();
    const { taskId, submissionId } = await help(u, c, null, { approve: false });
    await expectCode(as(modB, (tx) => reviewSubmission(tx, submissionId, false, "  ")), "invalid");
    await expectCode(as(modB, (tx) => reviewSubmission(tx, submissionId, false, "Text me on 91234567")), "invalid");
    await as(modB, (tx) => reviewSubmission(tx, submissionId, false, "Please say which photo you looked at"));
    expect(await getTaskStatus(taskId)).toBe("claimed");
    expect(await card(u, c)).toMatchObject({ stage: "browse", contributions: 0, pending: 0 });
    const h = await as(u, (tx) => cardHistory(tx, c));
    expect(h[0]).toMatchObject({ kind: "task_rejected", reason: "Please say which photo you looked at", counted: false });
    await expectCode(as(modA, (tx) => reviewSubmission(tx, submissionId, true, null)), "conflict");  // a decided answer stays decided
    const second = await as(u, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "Second photo from the top: the ear is tipped.", occurredAt: null }));
    await as(modA, (tx) => reviewSubmission(tx, second, true, null));
    expect((await card(u, c))!.stage).toBe("helping");
    // releasing instead: the request opens for someone else
    const { taskId: t2, submissionId: s2 } = await help(u, c, null, { approve: false });
    await as(modB, (tx) => reviewSubmission(tx, s2, false, "Not quite what was asked"));
    const bystander = await member();
    await expectCode(as(bystander, (tx) => releaseTask(tx, t2)), "forbidden");
    await as(u, (tx) => releaseTask(tx, t2));
    expect(await getTaskStatus(t2)).toBe("open");
  });

  it("nobody can approve their own answer: not through the app, and not even by a direct write as the table owner", async () => {
    const c = await cat();
    // modB answers a request that modA asked for
    const { submissionId } = await help(modB, c, null, { creator: modA, approve: false });
    await expectCode(as(modB, (tx) => reviewSubmission(tx, submissionId, true, null)), "forbidden");
    await expectCode(as(modB, (tx) => reviewSubmission(tx, submissionId, false, "Rejecting my own")), "forbidden");
    await expect(q("update public.helper_task_submissions set status = 'approved', reviewer_id = member_id, reviewed_at = now() where id = $1", [submissionId])).rejects.toThrow(/check/);
    expect((await card(modB, c))!.stage).toBe("browse");
    expect(await as(modB, (tx) => pendingReviewCount(tx))).toBe(await n1(
      "select count(*)::int as n from public.helper_task_submissions where neighbourhood_id = $1 and status = 'pending' and member_id <> $2", [nb.id, modB.id]));
    await as(modA, (tx) => reviewSubmission(tx, submissionId, true, null));                         // a different moderator can
    expect((await card(modB, c))!.stage).toBe("helping");
  });

  it("two moderators approving at the same moment produce one decision and one contribution", async () => {
    const u = await member(), c = await cat();
    const { taskId, submissionId } = await help(u, c, null, { approve: false });
    const results = await Promise.allSettled([
      as(modA, (tx) => reviewSubmission(tx, submissionId, true, null)),
      as(modB, (tx) => reviewSubmission(tx, submissionId, true, null)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.code).toBe("conflict");
    expect(await n1("select count(*)::int as n from public.helper_task_events where task_id = $1 and action = 'approved'", [taskId])).toBe(1);
    expect((await card(u, c))!.contributions).toBe(1);
    // the same reviewer tapping twice is simply the same decision
    const again = await help(u, c, null, { approve: false });
    await Promise.all([as(modA, (tx) => reviewSubmission(tx, again.submissionId, true, null)), as(modA, (tx) => reviewSubmission(tx, again.submissionId, true, null))]);
    expect(await n1("select count(*)::int as n from public.helper_task_events where task_id = $1 and action = 'approved'", [again.taskId])).toBe(1);
    expect((await card(u, c))!.contributions).toBe(1);                                              // same day: still one
  });

  it("holds one request per cat and three in all, and rate-limits claims", async () => {
    const u = await member(), c = await cat();
    const a = await request(modA, c), b = await request(modA, c), b2 = await request(modA, c);
    await as(u, (tx) => claimTask(tx, a));
    await expectCode(as(u, (tx) => claimTask(tx, b)), "conflict");
    await as(u, (tx) => releaseTask(tx, a));
    // two tabs picking up two requests for the same cat at the same moment: one wins
    const both = await Promise.allSettled([as(u, (tx) => claimTask(tx, b)), as(u, (tx) => claimTask(tx, b2))]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (let i = 0; i < 2; i++) {
      const t = await request(modA, await cat());
      await as(u, (tx) => claimTask(tx, t));
    }
    const fourth = await request(modA, await cat());
    await expectCode(as(u, (tx) => claimTask(tx, fourth)), "conflict");                            // a fourth in hand
    const busy = await member();
    for (let i = 0; i < 12; i++) {
      const t = await request(modB, await cat());
      await as(busy, (tx) => claimTask(tx, t));
      await as(busy, (tx) => releaseTask(tx, t));
    }
    const oneMore = await request(modB, await cat());
    await expectCode(as(busy, (tx) => claimTask(tx, oneMore)), "rate_limited");
    expect(await getTaskStatus(oneMore)).toBe("open");
  });

  it("a request asked of one neighbour can only be picked up by that neighbour", async () => {
    const u = await member(), v = await member(), c = await cat();
    const t = await request(modA, c, { kind: "care_check", assignee: u.id });
    await expectCode(as(v, (tx) => claimTask(tx, t)), "forbidden");
    await as(u, (tx) => claimTask(tx, t));
    expect((await as(u, (tx) => getTask(tx, t)))).toMatchObject({ status: "claimed", claimedBy: u.id, assignedTo: u.id });
  });
});

async function getTaskStatus(id: string) { return (await q<{ status: string }>("select status from public.helper_tasks where id = $1", [id]))[0].status; }

describe("stages: one step per local day, three days for a completed card", () => {
  it("someone who never sees the cat can reach the completed card, marked Introduced; a later sighting adds Met", async () => {
    const u = await member(), c = await cat("Pepper");
    await help(u, c, daysAgo(6), { kind: "profile_detail" });
    expect(await card(u, c)).toMatchObject({ stage: "helping", base: "introduced", contributions: 1 });
    await help(u, c, daysAgo(4), { kind: "duplicate_review" });
    expect(await card(u, c)).toMatchObject({ stage: "helping", contributions: 2 });
    await help(u, c, daysAgo(2), { kind: "profile_detail" });
    const done = await card(u, c);
    expect(done).toMatchObject({ stage: "friend", base: "introduced", met: false, contributions: 3, metOn: null });
    expect(done!.firstHelpedOn).toBe(localDateKey(daysAgo(6), TZ));
    expect(done!.lastHelpedOn).toBe(localDateKey(daysAgo(2), TZ));
    expect(await n1("select count(*)::int as n from public.care_logs where author_id = $1", [u.id])).toBe(0);
    expect(await stamps(u)).toHaveLength(0);
    await log(u, c);
    expect(await card(u, c)).toMatchObject({ stage: "friend", base: "met", met: true, contributions: 3 });
    // the pure rules agree with the database
    expect(stageFor({ met: false, days: 3 })).toBe("friend");
    expect(baseMark({ met: false, days: 3 })).toBe("introduced");
  });

  it("several approvals for the same member, cat and local day count once; another cat or another member is separate", async () => {
    const u = await member(), v = await member(), c = await cat(), d = await cat();
    const noon = new Date(startOfLocalDay(daysAgo(3), TZ).getTime() + 12 * HOUR);
    await help(u, c, noon);
    await help(u, c, new Date(noon.getTime() + 2 * HOUR));
    await help(u, c, new Date(noon.getTime() + 5 * HOUR));
    expect(await card(u, c)).toMatchObject({ stage: "helping", contributions: 1 });
    const h = (await as(u, (tx) => cardHistory(tx, c))).filter((x) => x.kind === "task_approved");
    expect(h).toHaveLength(3);                                                     // all three are recorded
    expect(h.filter((x) => x.counted)).toHaveLength(1);                            // one shows on the card
    await help(u, d, new Date(noon.getTime() + 3 * HOUR));
    expect((await card(u, d))!.contributions).toBe(1);
    await help(v, c, new Date(noon.getTime() + 4 * HOUR));
    expect((await card(v, c))!.contributions).toBe(1);
    expect((await card(u, c))!.contributions).toBe(1);
  });

  it("midnight in Singapore is the boundary: 23:59 and 00:01 are two days, 00:01 and 00:02 are one", async () => {
    const u = await member(), c = await cat();
    const midnight = new Date(startOfLocalDay(new Date(), TZ).getTime() - 24 * HOUR);   // yesterday 00:00 local
    await help(u, c, new Date(midnight.getTime() - 60_000));                             // 23:59 the day before
    expect((await card(u, c))!.contributions).toBe(1);
    await help(u, c, new Date(midnight.getTime() + 60_000));                             // 00:01
    expect((await card(u, c))!.contributions).toBe(2);
    await help(u, c, new Date(midnight.getTime() + 120_000));                            // 00:02, same local day
    expect(await card(u, c)).toMatchObject({ contributions: 2, stage: "helping" });
    // the day comes from when the help happened, not from when it was approved (all three were approved today)
    const days = await q<{ d: string }>(
      `select distinct to_char((s.occurred_at at time zone 'Asia/Singapore')::date, 'YYYY-MM-DD') as d
         from public.helper_task_submissions s where s.member_id = $1 order by 1`, [u.id]);
    expect(days.map((r) => r.d)).toEqual([localDateKey(new Date(midnight.getTime() - 60_000), TZ), localDateKey(new Date(midnight.getTime() + 60_000), TZ)]);
  });

  it("refuses a date from before the request was picked up, or in the future", async () => {
    const u = await member(), c = await cat();
    const taskId = await request(modA, c, { createdAt: daysAgo(10) });                  // the request itself is ten days old
    await as(u, (tx) => claimTask(tx, taskId));                                         // …but it was picked up just now
    for (const when of [daysAgo(3), daysAgo(1), new Date(Date.now() - 5 * 60_000)]) {
      await expectCode(as(u, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "Claiming an earlier day", occurredAt: when })), "invalid");
    }
    await expectCode(as(u, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "Claiming tomorrow", occurredAt: new Date(Date.now() + 24 * HOUR) })), "invalid");
    expect(await n1("select count(*)::int as n from public.helper_task_submissions where task_id = $1", [taskId])).toBe(0);
    const sid = await as(u, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "Done just now", occurredAt: null }));
    await as(modB, (tx) => reviewSubmission(tx, sid, true, null));
    expect(await card(u, c)).toMatchObject({ contributions: 1, lastHelpedOn: localDateKey(new Date(), TZ) });
    // and the table itself refuses an occurrence later than its submission
    await expect(q("update public.helper_task_submissions set occurred_at = submitted_at + interval '1 day' where id = $1", [sid])).rejects.toThrow(/check/);
  });

  it("reopening a request, or withdrawing an approval, steps the card back down straight away", async () => {
    const u = await member(), c = await cat();
    const a = await help(u, c, daysAgo(5));
    await help(u, c, daysAgo(3));
    const z = await help(u, c, daysAgo(1));
    await log(u, c);
    expect(await card(u, c)).toMatchObject({ stage: "friend", contributions: 3, met: true });

    await expectCode(as(u, (tx) => reopenTask(tx, a.taskId, "I want it back")), "forbidden");
    await expectCode(as(modA, (tx) => reopenTask(tx, a.taskId, "")), "invalid");
    await as(modA, (tx) => reopenTask(tx, a.taskId, "The detail was still wrong on the profile"));
    expect(await card(u, c)).toMatchObject({ stage: "helping", contributions: 2, met: true });
    expect(await getTaskStatus(a.taskId)).toBe("open");

    await expectCode(as(u, (tx) => invalidateApproval(tx, z.submissionId, "mine")), "forbidden");
    await as(modB, (tx) => invalidateApproval(tx, z.submissionId, "Approved by mistake"));
    expect(await card(u, c)).toMatchObject({ stage: "helping", contributions: 1 });
    expect(await getTaskStatus(z.taskId)).toBe("open");                              // the need stands again
    await expectCode(as(modB, (tx) => invalidateApproval(tx, z.submissionId, "Twice")), "conflict");
    const kinds = (await as(u, (tx) => cardHistory(tx, c))).map((h) => `${h.kind}:${h.counted}`).sort();
    expect(kinds).toEqual(["stamp_valid:true", "task_approved:true", "task_invalidated:false", "task_invalidated:false"]);
    expect((await as(u, (tx) => cardHistory(tx, c))).find((h) => h.kind === "task_invalidated" && h.reason === "Approved by mistake")).toBeTruthy();

    // the reopened request can be done again (by anyone), and counts once more
    await as(u, (tx) => claimTask(tx, a.taskId));
    const sid = await as(u, (tx) => submitTask(tx, { taskId: a.taskId, requestId: uuid(), answer: "Fixed and checked again", occurredAt: null }));
    await as(modB, (tx) => reviewSubmission(tx, sid, true, null));
    expect((await card(u, c))!.contributions).toBe(2);
    // taking the last step away while the sighting stands leaves the first hello
    const w = await member();
    await log(w, c);
    const only = await help(w, c, null);
    expect((await card(w, c))!.stage).toBe("helping");
    await as(modA, (tx) => invalidateApproval(tx, only.submissionId, "Approved the wrong answer"));
    expect(await card(w, c)).toMatchObject({ stage: "met", contributions: 0, met: true });
  });

  it("closing a request with an answer waiting marks the answer withdrawn and earns nothing", async () => {
    const u = await member(), c = await cat();
    const { taskId } = await help(u, c, null, { approve: false });
    await as(modA, (tx) => closeTask(tx, taskId, "No longer needed"));
    expect(await card(u, c)).toMatchObject({ stage: "browse", pending: 0 });
    expect((await as(u, (tx) => cardHistory(tx, c)))[0]).toMatchObject({ kind: "task_withdrawn", counted: false });
    await expectCode(as(u, (tx) => claimTask(tx, taskId)), "conflict");
  });
});

describe("merged, hidden and removed things", () => {
  it("a member who met both profiles ends with one card after a merge: one stamp, and help from both counted without doubling", async () => {
    const u = await member(), a = await cat("Tabby A"), b = await cat("Tabby B");
    const [early] = await log(u, a, { at: new Date(Date.now() - 30 * HOUR) });
    await log(u, b, { at: new Date(Date.now() - 2 * HOUR) });
    const sameDay = new Date(startOfLocalDay(daysAgo(2), TZ).getTime() + 10 * HOUR);
    await help(u, a, sameDay);
    await help(u, b, new Date(sameDay.getTime() + HOUR));                           // same local day, the other profile
    await help(u, b, daysAgo(4));
    expect((await as(u, (tx) => listCards(tx))).map((x) => [x.name, x.contributions, x.met])).toEqual([["Tabby A", 1, true], ["Tabby B", 2, true]]);

    const v = (id: string) => q<{ version: number }>("select version from public.cats where id = $1", [id]).then((r) => r[0].version);
    const [va, vb] = [await v(a), await v(b)];
    await as(modA, (tx) => mergeCats(tx, a, b, {}, va, vb));

    const cards = await as(u, (tx) => listCards(tx));
    expect(cards).toHaveLength(1);                                                  // one card
    expect(cards[0]).toMatchObject({ catId: b, met: true, contributions: 2, stage: "helping" });   // 2 distinct days, not 3 rewards
    expect(cards[0].metOn).toBe(localDateKey(new Date(Date.now() - 30 * HOUR), TZ));               // the earlier of the two sightings
    const live = await q<{ status: string; cat_id: string; origin_log_id: string }>(
      "select status, cat_id, origin_log_id from public.fieldbook_stamps where member_id = $1 and status <> 'merged'", [u.id]);
    expect(live).toEqual([{ status: "valid", cat_id: b, origin_log_id: early }]);
    expect(await n1("select count(*)::int as n from public.fieldbook_stamps where member_id = $1 and status = 'merged'", [u.id])).toBe(1);
    // the old link still resolves to the same card
    expect(await card(u, a)).toMatchObject({ catId: b, contributions: 2 });
    expect((await as(u, (tx) => cardSummary(tx, a)))!.catId).toBe(b);
    expect(await n1("select count(*)::int as n from public.helper_tasks where cat_id = $1", [a])).toBe(0);
    expect(await n1("select count(*)::int as n from public.helper_tasks where filed_cat_id = $1", [a])).toBe(1);   // the trail remembers
    // a member who had only met the merged-away profile keeps their stamp, on the surviving card
    const w = await member(), x = await cat("Dup X"), y = await cat("Dup Y");
    await log(w, x);
    const [vx, vy] = [await v(x), await v(y)];
    await as(modB, (tx) => mergeCats(tx, x, y, {}, vx, vy));
    expect((await as(w, (tx) => listCards(tx))).map((c) => [c.catId, c.met])).toEqual([[y, true]]);
    // and nobody is told "You met…" again because of a merge
    const again = await log(w, y);
    expect(await as(w, (tx) => newStampsForLogs(tx, again))).toEqual([]);
  });

  it("a cat kept off the map earns no stamp and no celebration, and cannot be the subject of an in-person check", async () => {
    const u = await member(), early = await member(), c = await cat("Shy one");
    await log(early, c);                                                            // met before the cat was hidden
    await as(modA, (tx) => tx.exec("select api.set_cat_map_hidden($1, true, 'Vulnerable')", [c]));
    const ids = await log(u, c);
    expect(await as(u, (tx) => newStampsForLogs(tx, ids))).toEqual([]);
    expect(await stamps(u, c)).toHaveLength(0);
    expect(await card(u, c)).toMatchObject({ stage: "browse", mapHidden: true });
    await expectCode(as(modA, (tx) => createTask(tx, { catId: c, kind: "care_check", title: "Go and look for the shy one", detail: null, assigneeId: null, confirmEveryday: true })), "invalid");
    // the earlier card still exists and explains itself, flagged so the screen stays quiet
    expect(await card(early, c)).toMatchObject({ stage: "met", mapHidden: true });
    expect(await as(early, (tx) => cardSummary(tx, c))).toMatchObject({ stage: "met", celebrate: false });
    expect((await as(early, (tx) => cardHistory(tx, c)))[0].kind).toBe("stamp_valid");
  });

  it("a concern raised in the same save is never met with a celebration", async () => {
    const u = await member(), c = await cat();
    const ids = await log(u, c);
    await as(u, (tx) => openFollowUp(tx, { catId: c, category: "eyes_or_skin", note: "Scratching one ear a lot", originLogId: ids[0] }));
    expect(await as(u, (tx) => newStampsForLogs(tx, ids))).toEqual([]);
    expect(await as(u, (tx) => newStampsForLogs(tx, ids, { concern: true }))).toEqual([]);
    expect((await card(u, c))!.met).toBe(true);                                     // the record itself is unaffected
  });

  it("a portrait that is removed disappears from the card on the next read", async () => {
    const u = await member(), c = await cat();
    await log(u, c);
    const photo = async () => (await q<{ id: string }>(
      `insert into public.photos (neighbourhood_id, owner_id, cat_id, purpose, visibility, object_key, thumb_key, width, height, bytes, reviewed_by_owner)
       values ($1, $2, $3, 'gallery', 'neighbourhood', $4, $5, 100, 100, 1000, true) returning id`, [nb.id, modA.id, c, `p/${uuid()}`, `t/${uuid()}`]))[0].id;
    const p1 = await photo();
    await q("update public.cats set portrait_photo_id = $2 where id = $1", [c, p1]);
    expect((await card(u, c))!.portraitPhotoId).toBe(p1);
    await as(modB, (tx) => tx.exec("select api.moderate_photo($1, 'remove', 'Shows a doorway')", [p1]));
    expect((await card(u, c))!.portraitPhotoId).toBeNull();
    const p2 = await photo();
    const other2 = await member();
    await as(other2, (tx) => tx.exec("select api.flag_photo($1, 'location_or_landmark')", [p2]));   // held for review: not shown either
    expect((await card(u, c))!.portraitPhotoId).toBeNull();
    expect((await as(u, (tx) => listCards(tx)))[0].portraitPhotoId).toBeNull();
  });
});

describe("Yishun together: a weekly list frozen on Monday", () => {
  const { weekStart, cutoff } = weekWindow(new Date(), TZ);
  const before = (h: number) => new Date(cutoff.getTime() - h * HOUR);
  const together = (u: TestUser) => as(u, (tx) => yishunTogether(tx));
  /** Fixture only: forget a freeze that happened while the fixtures were still being arranged, so the first real
   *  visit rebuilds the list from the event trail as it stood at the cutoff. */
  const unfreeze = (nid: string) => q("delete from public.fieldbook_weeks where neighbourhood_id = $1", [nid]);
  async function finish(m: TestUser, taskId: string, reviewer: TestUser) {
    await as(m, (tx) => claimTask(tx, taskId));
    const sid = await as(m, (tx) => submitTask(tx, { taskId, requestId: uuid(), answer: "Looked into it, all as recorded.", occurredAt: null }));
    await as(reviewer, (tx) => reviewSubmission(tx, sid, true, null));
    return sid;
  }

  it("with nothing on the list it says so: no bar, no division, no postcard, however much is done later", async () => {
    const n = await hood();
    const ma = await makeUser({ nid: n.id, role: "moderator" }), mb = await makeUser({ nid: n.id, role: "moderator" }), u = await makeUser({ nid: n.id });
    expect(await together(u)).toEqual({ weekStart, total: 0, done: 0, newThisWeek: 0, postcard: false });
    const c = await makeCat(n.id, ma.id, "Solo");
    const t = await request(ma, c);                                                 // written down after the cutoff
    expect(await together(u)).toEqual({ weekStart, total: 0, done: 0, newThisWeek: 1, postcard: false });
    await finish(u, t, mb);
    expect(await together(u)).toEqual({ weekStart, total: 0, done: 0, newThisWeek: 0, postcard: false });
    expect(await as(u, (tx) => postcards(tx))).toEqual([]);
    expect((await as(u, (tx) => getCard(tx, c)))!.stage).toBe("helping");           // the card works without any weekly goal
  });

  it("freezes the requests open at Monday 00:00, counts each reviewed one once, and opens one postcard for everyone", async () => {
    const n = await hood();
    const ma = await makeUser({ nid: n.id, role: "moderator" }), mb = await makeUser({ nid: n.id, role: "moderator" });
    const u = await makeUser({ nid: n.id }), v = await makeUser({ nid: n.id }), hider = await makeUser({ nid: n.id });
    await as(hider, (tx) => setFieldbookHidden(tx, true));
    const cats = [await makeCat(n.id, ma.id, "One"), await makeCat(n.id, ma.id, "Two"), await makeCat(n.id, ma.id, "Three"), await makeCat(n.id, ma.id, "Four")];
    const t1 = await request(ma, cats[0], { createdAt: before(50) });
    const t2 = await request(ma, cats[1], { createdAt: before(30) });
    const t3 = await request(ma, cats[2], { createdAt: before(1) });
    // closed before the week began: not on the list
    const gone = await request(ma, cats[3], { createdAt: before(40) });
    await as(mb, (tx) => closeTask(tx, gone, "Sorted out already"));
    await q("update public.helper_task_events set at = $2 where task_id = $1 and action = 'closed'", [gone, before(20)]);
    // written down after the cutoff: shown as new, outside the list
    await request(ma, cats[3]);
    await unfreeze(n.id);

    expect(await together(u)).toEqual({ weekStart, total: 3, done: 0, newThisWeek: 1, postcard: false });
    expect((await q<{ task_id: string }>("select task_id from public.fieldbook_week_tasks where neighbourhood_id = $1 order by task_id", [n.id])).map((r) => r.task_id))
      .toEqual([t1, t2, t3].sort());
    // frozen means frozen: an old-dated request that turns up afterwards does not join this week's list
    await request(ma, cats[3], { createdAt: before(10) });
    expect((await together(v))!.total).toBe(3);

    const s1 = await finish(u, t1, mb);
    expect(await together(v)).toMatchObject({ total: 3, done: 1, postcard: false });
    // waiting for review is not done
    await as(v, (tx) => claimTask(tx, t2));
    const s2 = await as(v, (tx) => submitTask(tx, { taskId: t2, requestId: uuid(), answer: "Compared both, they read as one cat.", occurredAt: null }));
    expect((await together(u))!.done).toBe(1);
    await as(ma, (tx) => reviewSubmission(tx, s2, true, null));
    const s3 = await finish(u, t3, ma);
    const all = { weekStart, total: 3, done: 3, newThisWeek: 1, postcard: true };
    for (const who of [u, v, ma, mb]) expect(await together(who)).toEqual(all);     // the same postcard for every member
    expect(await together(hider)).toBeNull();                                       // unless they chose not to see it
    expect((await as(v, (tx) => postcards(tx))).map((p) => [p.weekStart, p.total])).toEqual([[weekStart, 3]]);
    const unlocked = async () => (await q<{ at: Date }>("select postcard_unlocked_at as at from public.fieldbook_weeks where neighbourhood_id = $1 and week_start = $2", [n.id, weekStart]))[0].at;
    const firstUnlock = await unlocked();
    expect(firstUnlock).toBeInstanceOf(Date);
    expect(await n1("select count(*)::int as n from public.fieldbook_weeks where neighbourhood_id = $1", [n.id])).toBe(1);   // one row per neighbourhood and week

    // a reversal recomputes the shared count; it is never left looking finished
    await as(mb, (tx) => reopenTask(tx, t1, "The profile still shows the old detail"));
    expect(await together(u)).toMatchObject({ total: 3, done: 2, postcard: false });
    expect(await as(u, (tx) => postcards(tx))).toEqual([]);
    await finish(v, t1, mb);                                                        // done again: counted once, not twice
    expect(await together(u)).toMatchObject({ total: 3, done: 3, postcard: true });
    expect((await unlocked()).getTime()).toBe(firstUnlock.getTime());               // unlocked once
    // a withdrawn approval puts its request back on the list as not done
    await expectCode(as(mb, (tx) => invalidateApproval(tx, s1, "Already replaced")), "conflict");
    await as(mb, (tx) => invalidateApproval(tx, s3, "Wrong answer approved"));
    expect(await together(v)).toMatchObject({ total: 3, done: 2, postcard: false });
    // a request a moderator closes as no longer needed leaves the count instead of standing undone forever
    await as(ma, (tx) => closeTask(tx, t3, "The profile was corrected another way"));
    expect(await together(v)).toMatchObject({ total: 2, done: 2, postcard: true });
  }, 60_000);

  it("rolls over on the next Monday: what is still open carries forward, what is done does not", async () => {
    const n = await hood();
    const ma = await makeUser({ nid: n.id, role: "moderator" }), mb = await makeUser({ nid: n.id, role: "moderator" }), u = await makeUser({ nid: n.id });
    const c1 = await makeCat(n.id, ma.id, "Uno"), c2 = await makeCat(n.id, ma.id, "Dos"), c3 = await makeCat(n.id, ma.id, "Tres");
    const carried = await request(ma, c1, { createdAt: before(26) });
    const finished = await request(ma, c2, { createdAt: before(25) });
    const midweek = await request(ma, c3);                                          // new this week, still open at the next cutoff
    expect(await together(u)).toMatchObject({ total: 2, done: 0, newThisWeek: 1 });
    await finish(u, finished, mb);
    expect(await together(u)).toMatchObject({ total: 2, done: 1, newThisWeek: 1, postcard: false });

    // The next week is frozen by the same internal routine the app runs on the first visit after Monday 00:00.
    // (It is not callable by the runtime role; the test above proves that.)
    const nextMonday = new Date(cutoff.getTime() + 7 * 24 * HOUR);
    const next = (await q<{ ws: string }>("select to_char(app.fb_week_ensure($1, $2), 'YYYY-MM-DD') as ws", [n.id, new Date(nextMonday.getTime() + HOUR)]))[0].ws;
    expect(next).toBe(localDateKey(new Date(nextMonday.getTime() + HOUR), TZ));
    expect(weekWindow(new Date(nextMonday.getTime() + HOUR), TZ).weekStart).toBe(next);
    const row = (await q<{ cutoff_at: Date }>("select cutoff_at from public.fieldbook_weeks where neighbourhood_id = $1 and week_start = $2", [n.id, next]))[0];
    expect(row.cutoff_at.getTime()).toBe(nextMonday.getTime());                     // Monday 00:00 Singapore, to the millisecond
    const list = (await q<{ task_id: string }>("select task_id from public.fieldbook_week_tasks where neighbourhood_id = $1 and week_start = $2 order by task_id", [n.id, next])).map((r) => r.task_id);
    expect(list).toEqual([carried, midweek].sort());
    const status = (await q<{ s: { total: number; done: number; new_this_week: number } }>("select app.fb_week_status($1, $2::date) as s", [n.id, next]))[0].s;
    expect(status).toMatchObject({ total: 2, done: 0, new_this_week: 0 });
    // this week's frozen list is untouched by the rollover
    expect(await together(u)).toMatchObject({ weekStart, total: 2, done: 1 });
    // the last instant of Sunday still belongs to this week
    expect((await q<{ ws: string }>("select to_char(app.fb_week_ensure($1, $2), 'YYYY-MM-DD') as ws", [n.id, new Date(nextMonday.getTime() - 1000)]))[0].ws).toBe(weekStart);
  });
});

describe("the switch and the opt-out", () => {
  it("off for the neighbourhood: no cards, prompts or counts appear, care logging is untouched, and switching back on restores everything", async () => {
    const n = await hood();
    const ma = await makeUser({ nid: n.id, role: "moderator" }), mb = await makeUser({ nid: n.id, role: "moderator" }), u = await makeUser({ nid: n.id });
    const c = await makeCat(n.id, ma.id, "Switch");
    await log(u, c);
    const t = await request(ma, c);
    await as(u, (tx) => claimTask(tx, t));
    const sid = await as(u, (tx) => submitTask(tx, { taskId: t, requestId: uuid(), answer: "Checked and it reads correctly.", occurredAt: null }));
    await as(mb, (tx) => reviewSubmission(tx, sid, true, null));
    expect(await as(u, (tx) => getCard(tx, c))).toMatchObject({ stage: "helping", met: true });

    await expectCode(as(u, (tx) => setFieldbookEnabled(tx, false, "I do not like it")), "forbidden");
    await expectCode(as(ma, (tx) => setFieldbookEnabled(tx, false, "")), "invalid");
    await as(ma, (tx) => setFieldbookEnabled(tx, false, "Pausing while we review"));
    expect(await as(u, (tx) => fieldbookState(tx))).toEqual({ enabled: false, hidden: false, active: false, isGuest: false });
    expect(await as(u, (tx) => listCards(tx))).toEqual([]);
    expect(await as(u, (tx) => getCard(tx, c))).toBeNull();
    expect(await as(u, (tx) => cardSummary(tx, c))).toBeNull();
    expect(await as(u, (tx) => cardHistory(tx, c))).toEqual([]);
    expect(await as(u, (tx) => yishunTogether(tx))).toBeNull();

    // every core care flow behaves exactly as before
    const v = await makeUser({ nid: n.id });
    const ids = await log(v, c);
    expect(ids).toHaveLength(1);
    expect(await as(v, (tx) => newStampsForLogs(tx, ids))).toEqual([]);             // no prompt while it is off
    const [fed] = await log(v, c, { type: "fed", seen: true });
    await as(v, (tx) => correctLog(tx, fed, 1, { note: "Half a can" }, null));
    await as(v, (tx) => voidLog(tx, fed, 2, "Logged twice"));
    await as(v, (tx) => restoreLog(tx, fed, 3));
    const fu = await as(v, (tx) => openFollowUp(tx, { catId: c, category: "observation", note: "Looked a little thin" }));
    expect(fu).toBeTruthy();
    // requests are everyday coordination and keep working with the game off
    const t2 = await request(ma, c);
    await as(v, (tx) => claimTask(tx, t2));
    const s2 = await as(v, (tx) => submitTask(tx, { taskId: t2, requestId: uuid(), answer: "Had a look, nothing to change.", occurredAt: null }));
    await as(mb, (tx) => reviewSubmission(tx, s2, true, null));

    await as(mb, (tx) => setFieldbookEnabled(tx, true, "Review finished"));
    expect(await as(u, (tx) => getCard(tx, c))).toMatchObject({ stage: "helping", met: true, contributions: 1 });
    expect(await as(v, (tx) => getCard(tx, c))).toMatchObject({ stage: "helping", met: true, contributions: 1 });   // kept while it was off
    expect((await q<{ action: string }>("select action from public.audit_events where neighbourhood_id = $1 and action like 'fieldbook.%' order by at, id", [n.id])).map((r) => r.action))
      .toEqual(["fieldbook.disabled", "fieldbook.enabled"]);
  });

  it("hidden by one member: nothing renders for them, nothing changes for anyone else, and care is the same", async () => {
    const u = await member(), v = await member(), c = await cat();
    await log(u, c);
    await log(v, c);
    await as(u, (tx) => setFieldbookHidden(tx, true));
    expect(await as(u, (tx) => fieldbookState(tx))).toEqual({ enabled: true, hidden: true, active: false, isGuest: false });
    expect(await as(u, (tx) => listCards(tx))).toEqual([]);
    expect(await as(u, (tx) => cardSummary(tx, c))).toBeNull();
    expect(await as(u, (tx) => yishunTogether(tx))).toBeNull();
    const d = await cat();
    const ids = await log(u, d);                                                    // care logging is untouched
    expect(ids).toHaveLength(1);
    expect(await as(u, (tx) => newStampsForLogs(tx, ids))).toEqual([]);
    const { taskId } = await help(u, d, null);                                      // helping with requests is untouched too
    expect(await getTaskStatus(taskId)).toBe("done");
    expect((await card(v, c))!.met).toBe(true);                                     // nobody else is affected
    await as(u, (tx) => setFieldbookHidden(tx, false));
    expect((await as(u, (tx) => listCards(tx))).map((x) => [x.catId, x.stage]).sort()).toEqual([[c, "met"], [d, "helping"]].sort());
  });

  it("a neighbourhood that never switched it on sees nothing, and its care logs save as always", async () => {
    const n = await hood(false);
    const u = await makeUser({ nid: n.id }), m = await makeUser({ nid: n.id, role: "moderator" });
    const c = await makeCat(n.id, m.id, "Plain");
    const ids = await log(u, c);
    expect(ids).toHaveLength(1);
    expect(await as(u, (tx) => fieldbookState(tx))).toMatchObject({ enabled: false, active: false });
    expect(await as(u, (tx) => newStampsForLogs(tx, ids))).toEqual([]);
    expect(await as(u, (tx) => yishunTogether(tx))).toBeNull();
    expect(await as(u, (tx) => listCards(tx))).toEqual([]);
  });
});

describe("privacy", () => {
  it("no Fieldbook table has a column for a place, a coordinate or a report, and no payload carries one", async () => {
    const tables = ["fieldbook_prefs", "fieldbook_stamps", "fieldbook_weeks", "fieldbook_week_tasks", "helper_tasks", "helper_task_submissions", "helper_task_events"];
    const cols = await q<{ table_name: string; column_name: string }>(
      "select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name = any($1)", [tables]);
    expect(new Set(cols.map((c) => c.table_name)).size).toBe(tables.length);
    const risky = /zone|lat|lon|geo|coord|location|place|address|report|evidence|urgen|precise/i;
    expect(cols.filter((c) => risky.test(c.column_name) && c.column_name !== "client_request_id").map((c) => `${c.table_name}.${c.column_name}`)).toEqual([]);
    const fks = await q<{ target: string }>(
      `select distinct ccu.table_name as target from information_schema.table_constraints tc
         join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
        where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public' and tc.table_name = any($1)`, [tables]);
    expect(fks.map((f) => f.target).filter((t) => /report|location|zone/.test(t))).toEqual([]);

    const u = await member(), c = await cat("Biscuit");
    await q("insert into public.cat_locations (cat_id, neighbourhood_id, description, updated_by) values ($1, $2, 'Under the third bench by the gate', $3)", [c, nb.id, modB.id]);
    await as(u, (tx) => tx.exec(
      `insert into public.reports (neighbourhood_id, reporter_id, cat_id, type, original_observation, reviewed_description, description_source, urgency, client_request_id)
       values (app.nid(), app.uid(), $1, 'welfare', 'A private worry about this cat', 'A private worry about this cat', 'original', 'urgent', $2)`, [c, uuid()]));
    await log(u, c);
    await help(u, c, null);
    const payloads = JSON.stringify([
      await card(u, c), await as(u, (tx) => cardHistory(tx, c)), await as(u, (tx) => cardSummary(tx, c)), await as(u, (tx) => listCards(tx)),
      await as(u, (tx) => yishunTogether(tx)), await as(modA, (tx) => pilotCounts(tx)), await as(modA, (tx) => recentStamps(tx)),
    ]);
    expect(payloads).not.toMatch(/third bench|private worry|welfare|urgent|zone|"lat|"lon|precise/i);
    // a private report never opens a request, moves a card or changes the shared count
    expect((await card(u, c))!.contributions).toBe(1);
    expect(await n1("select count(*)::int as n from public.helper_tasks where cat_id = $1", [c])).toBe(1);
    const counts = await as(modA, (tx) => pilotCounts(tx));
    expect(Object.values(counts).every((x) => x === null || typeof x === "number")).toBe(true);     // numbers only
    await expectCode(as(u, (tx) => pilotCounts(tx)), "forbidden");
  });
});

describe("the fictional demo", () => {
  const DB = process.env.RANEW_TEST_DB ?? "ranew_test";
  /** A real session for a seeded persona, so the checks below run through the ordinary runtime role. */
  async function persona(id: string, name: string): Promise<TestUser> {
    const token = randomBytes(32).toString("base64url");
    await q("insert into auth.sessions (user_id, token_hash, expires_at) values ($1, $2, now() + interval '1 hour')", [id, sha(token)]);
    return { id, token, name };
  }
  /** Run the Fieldbook seed the way seedDemo will: one transaction, as the table owner. */
  async function seedAt(ctx: { nid: string; users: Record<string, string>; cats: Record<string, string> }, now: Date) {
    const c = await admin().connect();
    try {
      await c.query("begin");
      await seedFieldbook(c as never, { ...ctx, now });
      await c.query("commit");
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  }
  const weekCounts = async (nid: string, now: Date) => {
    const { weekStart } = weekWindow(now, TZ);
    const r = await q<{ s: { total: number; done: number; new_this_week: number; postcard_unlocked_at: string | null } }>("select app.fb_week_status($1, $2::date) as s", [nid, weekStart]);
    return { total: Number(r[0].s.total), done: Number(r[0].s.done), fresh: Number(r[0].s.new_this_week), postcard: r[0].s.postcard_unlocked_at };
  };

  it("seeds Aisha two confirmed days with Kaya, a real weekly list, and no stamp for anyone; one more confirmed day completes the card", async () => {
    const seeded = await seedDemo(DB, { withPhotos: false, feedCheckHour: 0 });
    const ctx = { nid: seeded.neighbourhoodId, users: seeded.users, cats: seeded.cats };
    // the demo seed now includes the Fieldbook seed (which is what switches the demo neighbourhood on);
    // running the Fieldbook seed again, twice, must still leave exactly one copy
    const now = new Date();
    await seedAt(ctx, now);
    await seedAt(ctx, now);                                                            // running it twice leaves one copy
    expect(await n1("select count(*)::int as n from public.helper_tasks where neighbourhood_id = $1", [ctx.nid])).toBe(7);
    expect(await n1("select count(*)::int as n from public.fieldbook_stamps where neighbourhood_id = $1", [ctx.nid])).toBe(0);
    expect(await n1("select count(*)::int as n from public.helper_tasks t join public.helper_task_submissions s on s.task_id = t.id where t.neighbourhood_id = $1 and (s.reviewer_id = s.member_id or t.created_by = s.member_id)", [ctx.nid])).toBe(0);

    const aisha = await persona(seeded.users.aisha, "Aisha"), ben = await persona(seeded.users.ben, "Ben"), mei = await persona(seeded.users.mei, "Mei");
    expect(await as(aisha, fieldbookState)).toMatchObject({ enabled: true, hidden: false, active: true, isGuest: false });
    const kaya = await card(aisha, seeded.cats.kaya);
    expect(kaya).toMatchObject({ stage: "helping", base: "introduced", met: false, contributions: 2, pending: 0 });
    expect(kaya!.firstHelpedOn).not.toBe(kaya!.lastHelpedOn);
    expect(await as(ben, (tx) => listCards(tx))).toEqual([]);
    expect((await card(ben, seeded.cats.ginger))!.stage).toBe("browse");

    // the weekly list as every member sees it: four requests were open on Monday, one is done and reviewed
    const t = await as(ben, (tx) => yishunTogether(tx));
    expect(t).toMatchObject({ weekStart: weekWindow(now, TZ).weekStart, total: 4, postcard: false });
    const begun = now.getTime() - weekWindow(now, TZ).cutoff.getTime() > 60_000;
    expect(t).toMatchObject(begun ? { done: 1, newThisWeek: 1 } : { done: 0, newThisWeek: 0 });

    // Ben's first sighting of Ginger is his to make
    const ids = await log(ben, seeded.cats.ginger);
    expect(await as(ben, (tx) => newStampsForLogs(tx, ids))).toEqual([{ catId: seeded.cats.ginger, name: "Ginger" }]);
    expect(await card(ben, seeded.cats.ginger)).toMatchObject({ stage: "met", base: "met" });

    // Aisha does the open request about Kaya today; Mei, not Aisha, confirms it
    const open = (await as(aisha, (tx) => listTasks(tx))).active.find((x) => x.catId === seeded.cats.kaya && x.status === "open")!;
    expect(open.title).toBe("Check Kaya's ear tip in recent photos");
    await as(aisha, (tx) => claimTask(tx, open.id));
    const sub = await as(aisha, (tx) => submitTask(tx, { taskId: open.id, requestId: uuid(), answer: "No ear tip is visible in any of the approved photos.", occurredAt: null }));
    expect((await card(aisha, seeded.cats.kaya))!.stage).toBe("helping");               // waiting earns nothing
    await expectCode(as(aisha, (tx) => reviewSubmission(tx, sub, true, null)), "forbidden");
    await as(mei, (tx) => reviewSubmission(tx, sub, true, null));
    const done = await card(aisha, seeded.cats.kaya);
    expect(done).toMatchObject({ stage: "friend", base: "introduced", contributions: 3 });
    expect(done!.story).toMatch(/calico/i);                                             // the approved bio, read at the time of asking

    // seeding the demo again wipes all of it cleanly, including the stamp and the answers
    const again = await seedDemo(DB, { withPhotos: false, feedCheckHour: 0 });
    expect(await n1("select count(*)::int as n from public.helper_tasks where neighbourhood_id = $1", [ctx.nid])).toBe(0);
    expect(await n1("select count(*)::int as n from public.fieldbook_stamps where member_id = $1", [ben.id])).toBe(0);
    // ...and the fresh demo holds exactly the seeded requests again: nothing carried over, nothing doubled,
    // no stamp, and Aisha's card for Kaya is back to two confirmed days (today's approval went with the old data)
    expect(await n1("select count(*)::int as n from public.helper_tasks where neighbourhood_id = $1", [again.neighbourhoodId])).toBe(7);
    expect(await n1("select count(*)::int as n from public.fieldbook_stamps where neighbourhood_id = $1", [again.neighbourhoodId])).toBe(0);
    const aishaAgain = await persona(again.users.aisha, "Aisha");
    expect(await card(aishaAgain, again.cats.kaya)).toMatchObject({ stage: "helping", contributions: 2, pending: 0 });
  }, 120_000);

  it("the seeded weekly list obeys the Monday freeze whatever moment the demo is seeded at", async () => {
    const seeded = await seedDemo(DB, { withPhotos: false, feedCheckHour: 0 });
    const ctx = { nid: seeded.neighbourhoodId, users: seeded.users, cats: seeded.cats };
    const monday = weekWindow(new Date(), TZ).cutoff;
    const moments = {
      "twenty seconds into Monday": new Date(monday.getTime() + 20_000),
      "Monday mid-morning": new Date(monday.getTime() + 10 * HOUR),
      "Thursday afternoon": new Date(monday.getTime() + 3 * 24 * HOUR + 15 * HOUR),
      "the last minute of Sunday": new Date(monday.getTime() + 7 * 24 * HOUR - 60_000),
    };
    for (const [label, at] of Object.entries(moments)) {
      await seedAt(ctx, at);
      const early = at.getTime() - monday.getTime() <= 60_000;
      expect(await weekCounts(ctx.nid, at), label).toEqual({ total: 4, done: early ? 0 : 1, fresh: early ? 0 : 1, postcard: null });
      // nothing in the trail is dated after the moment of seeding, and every answer is dated inside its claim
      expect(await n1("select count(*)::int as n from public.helper_task_events where neighbourhood_id = $1 and at > $2", [ctx.nid, at]), label).toBe(0);
      expect(await n1(
        `select count(*)::int as n from public.helper_task_submissions s join public.helper_tasks t on t.id = s.task_id
          where s.neighbourhood_id = $1 and not (t.created_at < t.claimed_at and t.claimed_at <= s.occurred_at and s.occurred_at <= s.submitted_at and s.submitted_at <= s.reviewed_at and s.reviewed_at <= $2)`,
        [ctx.nid, at]), label).toBe(0);
      // Aisha's two days are two different Singapore dates, both before the week of seeding
      const days = await q<{ d: string }>(
        `select distinct (s.occurred_at at time zone 'Asia/Singapore')::date::text as d from public.helper_task_submissions s
          where s.member_id = $1 and s.status = 'approved'`, [seeded.users.aisha]);
      expect(days.length, label).toBe(2);
      expect(days.every((d) => d.d < weekWindow(at, TZ).weekStart), label).toBe(true);
    }
    await seedDemo(DB, { withPhotos: false, feedCheckHour: 0 });                          // leave the demo as other suites expect it
  }, 120_000);
});

describe("what it costs", () => {
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const timed = async (fn: () => Promise<unknown>) => { const t = performance.now(); await fn(); return performance.now() - t; };

  it("measures what Fieldbook adds to a care save and to Home, against the same database with it disabled", async () => {
    const N = 24;
    const n = await hood(), mod = await makeUser({ nid: n.id, role: "moderator" }), mod2 = await makeUser({ nid: n.id, role: "moderator" });
    const people = await Promise.all(Array.from({ length: N }, () => makeUser({ nid: n.id })));
    const cats = await Promise.all(Array.from({ length: N }, (_, i) => makeCat(n.id, mod.id, `Cost ${i}`)));
    const feeders = await Promise.all(Array.from({ length: N }, () => makeUser({ nid: n.id })));
    // a weekly list of six, two of them done, so the Home query has real rows to count
    const monday = weekWindow(new Date(), TZ).cutoff.getTime();
    for (let i = 0; i < 6; i++) {
      const t = await request(mod, cats[i], { createdAt: new Date(monday - (i + 2) * HOUR) });
      if (i < 2) {
        await as(people[i], (tx) => claimTask(tx, t));
        const sub = await as(people[i], (tx) => submitTask(tx, { taskId: t, requestId: uuid(), answer: "Checked, it reads as recorded.", occurredAt: null }));
        await as(mod2, (tx) => reviewSubmission(tx, sub, true, null));
      }
    }
    await q("delete from public.fieldbook_weeks where neighbourhood_id = $1", [n.id]);
    await q("delete from app.rate_events");

    // 1. a care save with the stamp trigger switched off entirely (the "feature absent" baseline)
    await q("alter table public.care_logs disable trigger fieldbook");
    let off: number[];
    try {
      await log(feeders[0], cats[0]);                                                  // warm the connection and plans
      off = [];
      for (let i = 1; i < N; i++) off.push(await timed(() => log(feeders[i], cats[i])));
    } finally {
      await q("alter table public.care_logs enable trigger fieldbook");
    }
    // 2. the same save with the trigger on, when it is a first sighting (the most work it ever does)
    await log(people[0], cats[0]);
    const first: number[] = [];
    const firstIds: string[][] = [];
    for (let i = 1; i < N; i++) first.push(await timed(async () => { firstIds.push(await log(people[i], cats[i])); }));
    // 3. the same member seeing the same cat again, and an ordinary feed (the everyday cases)
    const repeat: number[] = [], feed: number[] = [];
    for (let i = 1; i < N; i++) repeat.push(await timed(() => log(people[i], cats[i])));
    for (let i = 1; i < N; i++) feed.push(await timed(() => log(people[i], cats[i], { type: "fed", seen: false })));
    // 4. the one extra query after a save, and the one extra query on Home
    const ask: number[] = [], home: number[] = [];
    for (let i = 0; i < firstIds.length; i++) ask.push(await timed(() => as(people[i + 1], (tx) => newStampsForLogs(tx, firstIds[i]))));
    await as(people[1], (tx) => yishunTogether(tx));                                   // the first visit of the week freezes the list
    for (let i = 1; i < N; i++) home.push(await timed(() => as(people[i], (tx) => yishunTogether(tx))));
    const bare: number[] = [];
    for (let i = 1; i < N; i++) bare.push(await timed(() => as(people[i], (tx) => tx.one("select 1 as ok"))));

    const r = (x: number) => Math.round(x * 10) / 10;
    const report = {
      saves_each: N - 1,
      care_save_ms_trigger_disabled: r(median(off)),
      care_save_ms_first_sighting: r(median(first)),
      care_save_ms_repeat_sighting: r(median(repeat)),
      care_save_ms_feed_not_seen: r(median(feed)),
      new_stamps_query_ms_incl_session: r(median(ask)),
      home_together_query_ms_incl_session: r(median(home)),
      empty_session_roundtrip_ms: r(median(bare)),
    };
    console.log(`FIELDBOOK_COST ${JSON.stringify(report)}`);
    expect(await as(people[1], (tx) => yishunTogether(tx))).toMatchObject({ total: 6, done: 2 });
    expect(await n1("select count(*)::int as n from public.fieldbook_stamps where neighbourhood_id = $1 and status = 'valid'", [n.id])).toBe(N);
    // generous ceilings: this is a guard against something pathological, not a benchmark
    expect(median(first) - median(off)).toBeLessThan(40);
    expect(median(repeat) - median(off)).toBeLessThan(25);
    expect(median(home) - median(bare)).toBeLessThan(25);
  }, 180_000);
});
