// Guest demo sandbox and map payload: every check goes through the runtime role with a real session token,
// so what passes here is what the database enforces, not what the pages happen to hide.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoSignIn, guestSignIn } from "@/server/auth";
import { closePools, withUser } from "@/server/db";
import { listCats } from "@/server/domain/cats";
import { loadHome } from "@/server/domain/home";
import { catHistory, logCare, revision, voidLog } from "@/server/domain/logs";
import { seedDemo } from "../../scripts/lib/seed-demo";
import { admin, closeAdmin, expectCode, uuid } from "../helpers";

const CFG = { timeZone: "Asia/Singapore", notSeenHours: 72, feedCheckHour: 0 };
const WHO = { neighbourhood: "Yishun", isDemo: true, isGuest: true };
let cats: Record<string, string>;
let nid: string;
let g1: string, g2: string, aisha: string, omar: string, mei: string;
const now = () => new Date();
const denied = async (p: Promise<unknown>) => {
  let err: unknown = null;
  let rows: unknown = null;
  try { rows = await p; } catch (e) { err = e; }
  // refused outright, or silently matched nothing (RLS) — either way nothing happened
  if (!err && rows !== 0 && !(Array.isArray(rows) && rows.length === 0) && rows !== null) throw new Error(`expected a refusal, got ${JSON.stringify(rows)}`);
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
});
afterAll(async () => {
  await closePools();
  await closeAdmin();
});

describe("a guest is a server-issued, expiring, demo-only identity", () => {
  it("is issued without any input from the visitor and lands in the fictional Yishun data only", async () => {
    const me = await withUser(g1, (tx) => tx.one<{ guest: boolean; nid: string; mod: boolean; verified: boolean }>(
      "select app.is_guest() as guest, app.nid() as nid, app.is_mod() as mod, app.is_verified() as verified"));
    expect(me).toEqual({ guest: true, nid, mod: false, verified: false });
    const list = await withUser(g1, (tx) => listCats(tx, now()));
    expect(list.map((c) => c.name).sort()).toEqual(["Ginger", "Kaya", "Kopi", "Mochi", "Oreo", "Pepper"]);
    expect(list.some((c) => c.name === "Milo")).toBe(false); // the other neighbourhood's cat
  });

  it("holds no membership, so nothing that asks for a member or moderator accepts it", async () => {
    const m = await admin().query("select count(*)::int as n from public.memberships m join auth.users u on u.id = m.user_id where u.is_guest");
    expect(m.rows[0].n).toBe(0);
    await expectCode(withUser(g1, (tx) => tx.exec("select api.require_member()")), "forbidden");
    await denied(withUser(g1, (tx) => tx.exec("select api.set_cat_map_hidden($1, true, 'testing')", [cats.mochi])));
    await denied(withUser(g1, (tx) => tx.exec("select api.join_with_invite('RIVER-DEMO')")));
  });

  it("is refused when the demo is switched off, and capped so requests cannot fill the tables", async () => {
    try {
      process.env.DEMO_MODE = "0";
      await expect(guestSignIn()).rejects.toThrow(/switched off/);
      process.env.DEMO_MODE = "1";
      process.env.GUEST_MAX_LIVE = "2";
      await expect(guestSignIn()).rejects.toThrow(); // two guests are already live
    } finally {
      process.env.DEMO_MODE = "1";
      delete process.env.GUEST_MAX_LIVE;
    }
    const live = await admin().query("select count(*)::int as n from auth.guests");
    expect(live.rows[0].n).toBe(2);
  });

  it("one-tap persona sign-in needs its own switch, separate from the guest demo", async () => {
    try {
      process.env.DEMO_PERSONA_LOGIN = "0";
      await expect(demoSignIn("mei")).rejects.toThrow();
    } finally {
      process.env.DEMO_PERSONA_LOGIN = "1";
    }
  });
});

describe("a guest's practice log is private to that guest", () => {
  const requestId = uuid();
  it("saves, shows for that guest, and changes nothing anyone else sees", async () => {
    const before = await withUser(aisha, (tx) => revision(tx));
    const mochiBefore = (await withUser(aisha, (tx) => listCats(tx, now()))).find((c) => c.name === "Mochi")!;
    const rows = await withUser(g1, (tx) => logCare(tx, { catId: cats.mochi, requestId, actions: [{ type: "fed" }], occurredAt: now(), directlySeen: true }, now()));
    expect(rows).toHaveLength(1);

    const mine = (await withUser(g1, (tx) => listCats(tx, now()))).find((c) => c.name === "Mochi")!;
    expect(mine.lastFedAt).not.toBe(mochiBefore.lastFedAt);
    expect(Date.now() - new Date(mine.lastFedAt!).getTime()).toBeLessThan(60_000);
    for (const other of [aisha, g2, mei]) {
      const theirs = (await withUser(other, (tx) => listCats(tx, now()))).find((c) => c.name === "Mochi")!;
      expect(theirs.lastFedAt).toBe(mochiBefore.lastFedAt);
      const history = await withUser(other, (tx) => catHistory(tx, cats.mochi));
      expect(history.some((h) => h.id === rows[0].id)).toBe(false);
    }
    expect(await withUser(aisha, (tx) => revision(tx))).toBe(before); // other sessions are not even told to refresh
    const stored = await admin().query("select sandbox_owner is not null as sandboxed from public.care_logs where id = $1", [rows[0].id]);
    expect(stored.rows[0].sandboxed).toBe(true);
  });

  it("survives a reload (same token) and a retry never doubles it", async () => {
    const again = await withUser(g1, (tx) => logCare(tx, { catId: cats.mochi, requestId, actions: [{ type: "fed" }], occurredAt: now(), directlySeen: true }, now()));
    expect(again).toHaveLength(1);
    const n = await admin().query("select count(*)::int as n from public.care_logs where client_request_id = $1", [requestId]);
    expect(n.rows[0].n).toBe(1);
  });

  it("a guest cannot forge a shared log by clearing the sandbox mark, or write as someone else", async () => {
    await denied(withUser(g1, (tx) => tx.exec("update public.care_logs set sandbox_owner = null where client_request_id = $1", [requestId])));
    const still = await admin().query("select count(*)::int as n from public.care_logs where client_request_id = $1 and sandbox_owner is not null", [requestId]);
    expect(still.rows[0].n).toBe(1);
    await denied(withUser(g2, (tx) => tx.exec("update public.care_logs set note = 'x' where client_request_id = $1", [requestId])));
  });

  it("a guest can undo their own practice log, and cannot touch a real one", async () => {
    const mine = await withUser(g1, (tx) => tx.one<{ id: string; version: number }>("select id, version from public.care_logs where client_request_id = $1", [requestId]));
    await withUser(g1, (tx) => voidLog(tx, mine!.id, mine!.version, "Logged by mistake"));
    const shared = await withUser(g1, (tx) => tx.one<{ id: string; version: number }>("select id, version from public.care_logs where sandbox_owner is null limit 1"));
    await expect(withUser(g1, (tx) => voidLog(tx, shared!.id, shared!.version, "not mine to remove"))).rejects.toThrow();
  });
});

describe("everything else is closed to guests by the database", () => {
  it("no cats, follow-ups, photos, likes, report places, evidence, profile edits or exact spots", async () => {
    const run = (sql: string, params: unknown[] = []) => withUser(g1, (tx) => tx.exec(sql, params));
    await denied(run("insert into public.cats (neighbourhood_id, name, created_by) values (app.nid(), 'Sneaky', app.uid())"));
    await denied(run("update public.cats set name = 'Renamed' where id = $1", [cats.mochi]));
    await denied(run("insert into public.follow_ups (neighbourhood_id, cat_id, category, created_by) values (app.nid(), $1, 'other', app.uid())", [cats.mochi]));
    await denied(run("insert into public.photos (id, neighbourhood_id, uploader_id, cat_id, object_key, thumb_key, width, height, visibility) values (gen_random_uuid(), app.nid(), app.uid(), $1, 'p/x', 't/x', 10, 10, 'neighbourhood')", [cats.mochi]));
    // a guest may send a report in words (tests/db/guest-reports.test.ts); its exact place and its photos stay closed
    await denied(run("insert into public.report_locations (report_id, neighbourhood_id, precise_location) values (gen_random_uuid(), app.nid(), 'behind the bins')"));
    await denied(run("insert into public.report_evidence (id, neighbourhood_id, uploader_id, object_key, width, height, bytes) values (gen_random_uuid(), app.nid(), app.uid(), 'e/x', 10, 10, 10)"));
    await denied(run("update public.profiles set display_name = 'Not a guest' where user_id = app.uid()"));
    const spots = await withUser(g1, (tx) => tx.rows("select 1 from public.cat_locations"));
    expect(spots).toHaveLength(0);
    const reports = await withUser(g1, (tx) => tx.rows("select 1 from public.reports"));
    expect(reports).toHaveLength(0);
    const name = await admin().query("select name from public.cats where id = $1", [cats.mochi]);
    expect(name.rows[0].name).toBe("Mochi");
  });

  it("expired guests are removed together with everything in their sandbox", async () => {
    const g3 = (await guestSignIn()).token;
    const rid = uuid();
    await withUser(g3, (tx) => logCare(tx, { catId: cats.kaya, requestId: rid, actions: [{ type: "seen" }], occurredAt: now(), directlySeen: true }, now()));
    const uid = (await withUser(g3, (tx) => tx.one<{ id: string }>("select app.uid() as id")))!.id;
    await admin().query("update auth.guests set expires_at = now() - interval '1 minute' where user_id = $1", [uid]);
    await admin().query("select * from auth.purge_expired()");
    const left = await admin().query(
      "select (select count(*) from auth.users where id = $1)::int as users, (select count(*) from public.care_logs where client_request_id = $2)::int as logs, (select count(*) from auth.sessions where user_id = $1)::int as sessions",
      [uid, rid]);
    expect(left.rows[0]).toEqual({ users: 0, logs: 0, sessions: 0 });
    // the shared demo data is untouched
    expect((await withUser(aisha, (tx) => listCats(tx, now()))).length).toBe(6);
  });
});

describe("map payload: broad zones only", () => {
  const home = (token: string) => withUser(token, (tx) => loadHome(tx, now(), CFG, WHO));
  const cat = async (token: string, name: string) => (await home(token)).cats.find((c) => c.name === name)!;

  it("carries zone ids and names, never a coordinate of any cat, even for a verified caretaker", async () => {
    for (const token of [g1, aisha, mei]) {
      const data = await home(token);
      const text = JSON.stringify(data.cats);
      expect(text).not.toMatch(/"(lat|lon|lng|latitude|longitude|x|y|coords?|point)"/i);
      const zoneIds = new Set(data.zones.map((z) => z.id));
      for (const c of data.cats) if (c.onMap) expect(zoneIds.has(c.zoneId!)).toBe(true);
      // the only positions in the payload are the predetermined zone centres, shared by every cat seen there
      expect(Object.keys(data.zones[0]).sort()).toEqual(["id", "name", "x", "y"]);
    }
  });

  it("agrees with the seeded picture: three cats need a check, each for one stated reason", async () => {
    const data = await home(aisha);
    expect(data.needsHelp).toBe(3);
    expect(data.cats.filter((c) => c.needsHelp).map((c) => `${c.name}: ${c.reason}`).sort()).toEqual(
      ["Kopi: Check requested", "Mochi: No feed logged today", "Oreo: Last seen 4 days ago"]);
    expect(data.cats.find((c) => c.name === "Oreo")!.fed).not.toBeNull(); // food was left for Oreo; that is not a sighting
  });

  it("food left without seeing the cat does not move it; a dated sighting with an area does", async () => {
    const z = await admin().query("select slug, id from public.zones where neighbourhood_id = $1", [nid]);
    const zone = Object.fromEntries(z.rows.map((r) => [r.slug, r.id])) as Record<string, string>;
    const before = await cat(aisha, "Oreo");
    await withUser(aisha, (tx) => logCare(tx, { catId: cats.oreo, requestId: uuid(), actions: [{ type: "fed" }], occurredAt: now(), directlySeen: false, zoneId: zone.east }, now()));
    const afterFood = await cat(aisha, "Oreo");
    expect(afterFood.zoneId).toBe(before.zoneId);
    expect(afterFood.seen?.text).toBe(before.seen?.text);
    await withUser(aisha, (tx) => logCare(tx, { catId: cats.oreo, requestId: uuid(), actions: [{ type: "seen" }], occurredAt: now(), directlySeen: true, zoneId: zone.east }, now()));
    const afterSeen = await cat(aisha, "Oreo");
    expect(afterSeen.zoneId).toBe(zone.east);
    expect(afterSeen.zoneName).toBe("Yishun East");
    expect(afterSeen.needsHelp).toBe(false);
  });

  it("a sighting without an area keeps the last known area; a zone from another neighbourhood is refused", async () => {
    await withUser(aisha, (tx) => logCare(tx, { catId: cats.oreo, requestId: uuid(), actions: [{ type: "seen" }], occurredAt: now(), directlySeen: true, zoneId: null }, now()));
    expect((await cat(aisha, "Oreo")).zoneName).toBe("Yishun East");
    const foreign = await admin().query("select z.id from public.zones z join public.neighbourhoods n on n.id = z.neighbourhood_id where n.slug = 'demo-riverside' limit 1");
    await expect(withUser(aisha, (tx) => logCare(tx, { catId: cats.oreo, requestId: uuid(), actions: [{ type: "seen" }], occurredAt: now(), directlySeen: true, zoneId: foreign.rows[0].id }, now()))).rejects.toThrow();
  });

  it("a moderator can hide a cat or a zone from the map; members cannot", async () => {
    await expect(withUser(aisha, (tx) => tx.exec("select api.set_cat_map_hidden($1, true, 'testing')", [cats.kaya]))).rejects.toThrow();
    await withUser(mei, (tx) => tx.exec("select api.set_cat_map_hidden($1, true, 'Kittens nearby')", [cats.kaya]));
    const hidden = await cat(aisha, "Kaya");
    expect(hidden).toMatchObject({ onMap: false, zoneId: null, zoneName: null, areaNote: "Area hidden" });
    await withUser(mei, (tx) => tx.exec("select api.set_cat_map_hidden($1, false, 'Safe again')", [cats.kaya]));
    expect((await cat(aisha, "Kaya")).onMap).toBe(true);

    await admin().query("update public.zones set map_hidden = true where neighbourhood_id = $1 and slug = 'park'", [nid]);
    const data = await home(aisha);
    expect(data.zones.some((zn) => zn.name === "Yishun Park")).toBe(false);
    expect(data.cats.filter((c) => c.zoneName === "Yishun Park" || c.areaNote === "Area hidden").every((c) => !c.onMap && c.zoneId === null)).toBe(true);
    await admin().query("update public.zones set map_hidden = false where neighbourhood_id = $1 and slug = 'park'", [nid]);
  });

  it("a cat with no dated sighting in an area is listed as Area unknown, not placed", async () => {
    const id = (await admin().query("insert into public.cats (neighbourhood_id, name, created_by) select $1, 'Newcomer', user_id from public.memberships where neighbourhood_id = $1 limit 1 returning id", [nid])).rows[0].id;
    const c = await cat(aisha, "Newcomer");
    expect(c).toMatchObject({ onMap: false, zoneId: null, areaNote: "Area unknown", seen: null, needsHelp: true, reason: "No sighting yet" });
    await admin().query("delete from public.cats where id = $1", [id]);
  });

  it("the other neighbourhood gets none of it", async () => {
    const data = await withUser(omar, (tx) => loadHome(tx, now(), CFG, { neighbourhood: "Riverside Row", isDemo: true, isGuest: false }));
    expect(data.cats.map((c) => c.name)).toEqual(["Milo"]);
    expect(JSON.stringify(data)).not.toMatch(/Mochi|Oreo|Kopi|Yishun Park/);
  });
});
