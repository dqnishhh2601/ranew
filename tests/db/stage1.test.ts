// Gate 1: clean database → seed → two members and a different-neighbourhood user → logging, corrections,
// status, follow-ups and direct permission checks against the database with ordinary user credentials.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { computeStatus, summarise } from "@/lib/status";
import { demoSignIn } from "@/server/auth";
import { closePools, withUser } from "@/server/db";
import { getCat, getCatLocation, listCats, setCatLocation } from "@/server/domain/cats";
import { actOnFollowUp, catFollowUps, openFollowUp, openFollowUps } from "@/server/domain/followups";
import { catHistory, correctLog, logCare, logRevisions, recentActivity, recentSimilar, restoreLog, revision, voidLog } from "@/server/domain/logs";
import { seedDemo } from "../../scripts/lib/seed-demo";
import { closeAdmin, expectCode, uuid } from "../helpers";

const CFG = { timeZone: "Asia/Singapore", notSeenHours: 72, feedCheckHour: 0 };
let cats: Record<string, string>;
let nid: string;
const t: Record<string, string> = {};

async function statuses(token: string, now = new Date()) {
  const list = await withUser(token, (tx) => listCats(tx, now));
  const map = Object.fromEntries(
    list.map((c) => [
      c.name,
      computeStatus({ lastFedAt: c.lastFedAt ? new Date(c.lastFedAt) : null, lastSeenAt: c.lastSeenAt ? new Date(c.lastSeenAt) : null, openFollowUps: c.openFollowUps }, now, CFG),
    ]),
  );
  return { list, map, summary: summarise(Object.values(map)) };
}

beforeAll(async () => {
  const seeded = await seedDemo(process.env.RANEW_TEST_DB ?? "ranew_test", { withPhotos: false });
  cats = seeded.cats;
  nid = seeded.neighbourhoodId;
  for (const p of ["aisha", "ben", "chitra", "devi", "mei", "omar"]) t[p] = (await demoSignIn(p)).token;
});
afterAll(async () => {
  await closePools();
  await closeAdmin();
});

describe("initial demo state", () => {
  it("matches the fixture table", async () => {
    const { list, map, summary } = await statuses(t.aisha);
    expect(list.map((c) => c.name)).toEqual(["Ginger", "Kaya", "Kopi", "Mochi", "Oreo", "Pepper"]);
    expect(map.Mochi).toMatchObject({ status: "needs_care", reasons: ["no_feed_today"] });
    expect(map.Oreo).toMatchObject({ status: "not_seen", reasons: ["not_seen"], daysSinceSeen: 4 });
    expect(map.Kopi).toMatchObject({ status: "needs_care", reasons: ["follow_up_open"] });
    for (const name of ["Ginger", "Pepper", "Kaya"]) expect(map[name].status, name).toBe("ok");
    expect(summary).toMatchObject({ totalCats: 6, attention: 3, ok: 3 });
    // Mochi is the only cat with no feeding logged today.
    expect(Object.entries(map).filter(([, s]) => !s.fedToday).map(([n]) => n)).toEqual(["Mochi"]);
  });

  it("the other neighbourhood sees only its own cat", async () => {
    const { list } = await statuses(t.omar);
    expect(list.map((c) => c.name)).toEqual(["Milo"]);
  });
});

describe("demo sign-in is a demo-only door", () => {
  it("is refused when DEMO_MODE is off, and for anything that is not a seeded demo persona", async () => {
    process.env.DEMO_MODE = "0";
    try {
      await expect(demoSignIn("mei")).rejects.toMatchObject({ code: "forbidden" });
    } finally {
      process.env.DEMO_MODE = "1";
    }
    await expect(demoSignIn("admin")).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("logging a feed, seen by a second session", () => {
  const requestId = uuid();
  let logId: string;

  it("Ben logs Mochi's feeding; Aisha's session sees the change and a higher revision", async () => {
    const before = await withUser(t.aisha, revision);
    const saved = await withUser(t.ben, (tx) =>
      logCare(tx, { catId: cats.mochi, requestId, actions: [{ type: "fed", amount: 0.5, unit: "can" }], occurredAt: new Date(), directlySeen: true }),
    );
    expect(saved).toHaveLength(1);
    logId = saved[0].id;
    expect(saved[0].authorName).toBe("Ben");

    const after = await withUser(t.aisha, revision);
    expect(after!).toBeGreaterThan(before!);
    const { map, summary } = await statuses(t.aisha);
    expect(map.Mochi.status).toBe("ok");
    expect(summary.attention).toBe(2);
    const feed = await withUser(t.aisha, (tx) => recentActivity(tx, new Date(), 5));
    expect(feed[0]).toMatchObject({ catName: "Mochi", authorName: "Ben", eventType: "fed", amount: 0.5, unit: "can" });
    // The next person about to feed Mochi is shown the recent feed first.
    const similar = await withUser(t.chitra, (tx) => recentSimilar(tx, cats.mochi, ["fed"], new Date()));
    expect(similar.map((l) => l.authorName)).toContain("Ben");
  });

  it("a retry and a concurrent double tap with the same request id never duplicate the row", async () => {
    const again = () =>
      withUser(t.ben, (tx) =>
        logCare(tx, { catId: cats.mochi, requestId, actions: [{ type: "fed", amount: 0.5, unit: "can" }], occurredAt: new Date(), directlySeen: true }),
      );
    const results = await Promise.all([again(), again(), again()]);
    for (const r of results) expect(r.map((l) => l.id)).toEqual([logId]);
    const history = await withUser(t.ben, (tx) => catHistory(tx, cats.mochi));
    expect(history.filter((l) => l.eventType === "fed" && l.authorName === "Ben")).toHaveLength(1);

    const double = uuid();
    const tap = () => withUser(t.chitra, (tx) => logCare(tx, { catId: cats.kaya, requestId: double, actions: [{ type: "water" }, { type: "seen" }], occurredAt: new Date(), directlySeen: true }));
    const [a, b] = await Promise.all([tap(), tap()]);
    expect(a.map((l) => l.id).sort()).toEqual(b.map((l) => l.id).sort());
    expect(a).toHaveLength(2);
  });

  it("a genuinely separate event (new request id) is allowed", async () => {
    const later = await withUser(t.ben, (tx) => logCare(tx, { catId: cats.mochi, requestId: uuid(), actions: [{ type: "water" }], occurredAt: new Date(), directlySeen: true }));
    expect(later[0].id).not.toBe(logId);
  });

  it("correction keeps history; another member cannot edit; a stale version is a recoverable conflict", async () => {
    await expectCode(withUser(t.chitra, (tx) => correctLog(tx, logId, 1, { amount: 2, unit: "can" }, null)), "forbidden");
    await withUser(t.ben, (tx) => correctLog(tx, logId, 1, { amount: 1, unit: "can" }, "Was a full can"));
    await expectCode(withUser(t.ben, (tx) => correctLog(tx, logId, 1, { amount: 3, unit: "can" }, null)), "conflict");
    const revs = await withUser(t.aisha, (tx) => logRevisions(tx, logId));
    expect(revs).toHaveLength(1);
    expect(revs[0]).toMatchObject({ action: "correct", reason: "Was a full can", editedByName: "Ben" });
    expect(revs[0].before).toMatchObject({ amount: 0.5, unit: "can", version: 1 });
  });

  it("voiding recomputes status; a moderator can restore", async () => {
    await withUser(t.ben, (tx) => voidLog(tx, logId, 2, "Logged on the wrong cat"));
    let s = await statuses(t.aisha);
    expect(s.map.Mochi.reasons).toEqual(["no_feed_today"]);
    expect((await withUser(t.aisha, (tx) => recentActivity(tx, new Date(), 50))).some((l) => l.id === logId)).toBe(false);
    await expectCode(withUser(t.ben, (tx) => correctLog(tx, logId, 3, { amount: 2, unit: "can" }, null)), "conflict");
    await withUser(t.mei, (tx) => restoreLog(tx, logId, 3));
    s = await statuses(t.aisha);
    expect(s.map.Mochi.status).toBe("ok");
    const revs = await withUser(t.aisha, (tx) => logRevisions(tx, logId));
    expect(revs.map((r) => r.action)).toEqual(["correct", "void", "restore"]);
  });

  it("derives last-fed from when it happened, not insertion order", async () => {
    const before = (await withUser(t.aisha, (tx) => getCat(tx, cats.mochi, new Date())))!.lastFedAt;
    await withUser(t.aisha, (tx) =>
      logCare(tx, { catId: cats.mochi, requestId: uuid(), actions: [{ type: "fed" }], occurredAt: new Date(Date.now() - 3 * 86_400_000), directlySeen: true }),
    );
    const after = (await withUser(t.aisha, (tx) => getCat(tx, cats.mochi, new Date())))!.lastFedAt;
    expect(after).toBe(before);
  });

  it("rejects future times and midnight is honoured with an injected clock", async () => {
    await expectCode(
      withUser(t.ben, (tx) => logCare(tx, { catId: cats.mochi, requestId: uuid(), actions: [{ type: "fed" }], occurredAt: new Date(Date.now() + 3_600_000), directlySeen: true })),
      "invalid",
    );
    // Same data, viewed just after the next local midnight: every cat lacks a feeding record for the new day.
    const tomorrow = new Date(Date.now() + 26 * 3_600_000);
    const { map } = await statuses(t.aisha, tomorrow);
    expect(Object.values(map).every((s) => !s.fedToday)).toBe(true);
  });
});

describe("Oreo: food left without a sighting", () => {
  it("stays Not seen after more food is left, and clears only on a real sighting", async () => {
    await withUser(t.ben, (tx) => logCare(tx, { catId: cats.oreo, requestId: uuid(), actions: [{ type: "fed", amount: 1, unit: "pouch" }], occurredAt: new Date(), directlySeen: false }));
    let s = await statuses(t.aisha);
    expect(s.map.Oreo).toMatchObject({ status: "not_seen", daysSinceSeen: 4, fedToday: true });
    const seenReq = uuid();
    const [seen] = await withUser(t.ben, (tx) => logCare(tx, { catId: cats.oreo, requestId: seenReq, actions: [{ type: "seen" }], occurredAt: new Date(), directlySeen: false }));
    expect(seen.directlySeen).toBe(true); // a Seen log is always a direct sighting
    s = await statuses(t.aisha);
    expect(s.map.Oreo.status).toBe("ok");
    await withUser(t.ben, (tx) => voidLog(tx, seen.id, 1, "Mistaken identity"));
    s = await statuses(t.aisha);
    expect(s.map.Oreo.status).toBe("not_seen");
  });
});

describe("follow-ups", () => {
  let fid: string;
  it("a second neighbour sees the claim; competing claims resolve to exactly one", async () => {
    const open = await withUser(t.ben, openFollowUps);
    expect(open).toHaveLength(1);
    fid = open[0].id;
    expect(open[0]).toMatchObject({ catName: "Kopi", state: "open" });
    const results = await Promise.allSettled([
      withUser(t.ben, (tx) => actOnFollowUp(tx, fid, "claim")),
      withUser(t.chitra, (tx) => actOnFollowUp(tx, fid, "claim")),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const loser = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(loser.reason.code).toBe("conflict");
    const seen = (await withUser(t.aisha, openFollowUps))[0];
    expect(seen.state).toBe("claimed");
    expect(["Ben", "Chitra"]).toContain(seen.assigneeName);
  });

  it("a claim is not a completed action, and a feeding never resolves it", async () => {
    await withUser(t.aisha, (tx) => logCare(tx, { catId: cats.kopi, requestId: uuid(), actions: [{ type: "fed" }], occurredAt: new Date(), directlySeen: true }));
    const s = await statuses(t.aisha);
    expect(s.map.Kopi.reasons).toContain("follow_up_open");
  });

  it("release, resolve with an observation, reopen", async () => {
    const cur = (await withUser(t.aisha, openFollowUps))[0];
    const holder = cur.assigneeName === "Ben" ? t.ben : t.chitra;
    const other = cur.assigneeName === "Ben" ? t.chitra : t.ben;
    await expectCode(withUser(other, (tx) => actOnFollowUp(tx, fid, "release")), "forbidden");
    await withUser(holder, (tx) => actOnFollowUp(tx, fid, "release"));
    expect((await withUser(t.aisha, openFollowUps))[0].state).toBe("open");
    await expectCode(withUser(holder, (tx) => actOnFollowUp(tx, fid, "resolve", "")), "invalid");
    await withUser(holder, (tx) => actOnFollowUp(tx, fid, "resolve", "Ear looks clean today, no scratching while I watched"));
    expect(await withUser(t.aisha, openFollowUps)).toHaveLength(0);
    expect((await statuses(t.aisha)).map.Kopi.status).toBe("ok");
    await withUser(t.aisha, (tx) => actOnFollowUp(tx, fid, "reopen", "Scratching again this evening"));
    const all = await withUser(t.aisha, (tx) => catFollowUps(tx, cats.kopi));
    expect(all[0]).toMatchObject({ state: "open", resolution: null });
  });

  it("a new follow-up is stamped with the caller, whatever the client sends", async () => {
    const id = await withUser(t.ben, (tx) => openFollowUp(tx, { catId: cats.pepper, category: "not_eating", note: "Left most of the food" }));
    const f = (await withUser(t.aisha, (tx) => catFollowUps(tx, cats.pepper))).find((x) => x.id === id)!;
    expect(f.createdByName).toBe("Ben");
  });
});

describe("permissions, checked directly against the database", () => {
  const direct = (token: string | null, sql: string, params: unknown[] = []) => withUser(token, (tx) => tx.rows(sql, params));

  it("a signed-out connection as the runtime role reads nothing", async () => {
    for (const table of ["cats", "care_logs", "follow_ups", "photos", "reports", "profiles", "memberships", "neighbourhoods", "cat_locations"]) {
      expect(await direct(null, `select * from public.${table}`), table).toHaveLength(0);
    }
    await expectCode(direct(null, "insert into public.care_logs (neighbourhood_id, cat_id, author_id, client_request_id, event_type, occurred_at) values ($1,$2,$3,$4,'fed',now())", [nid, cats.mochi, uuid(), uuid()]), "forbidden");
  });

  it("a bad or expired token is the same as no token", async () => {
    expect(await direct("not-a-real-token", "select * from public.cats")).toHaveLength(0);
  });

  it("a member of another neighbourhood cannot read or write here, even by id", async () => {
    expect(await direct(t.omar, "select * from public.cats where id = $1", [cats.mochi])).toHaveLength(0);
    expect(await direct(t.omar, "select * from public.care_logs where neighbourhood_id = $1", [nid])).toHaveLength(0);
    expect(await direct(t.omar, "select * from public.follow_ups where neighbourhood_id = $1", [nid])).toHaveLength(0);
    expect(await withUser(t.omar, (tx) => getCat(tx, cats.mochi, new Date()))).toBeNull();
    // Writing a log for a cat in another neighbourhood fails at the foreign key (neighbourhood is server-derived).
    await expectCode(withUser(t.omar, (tx) => logCare(tx, { catId: cats.mochi, requestId: uuid(), actions: [{ type: "fed" }], occurredAt: new Date(), directlySeen: true })), "invalid");
    await expectCode(
      direct(t.omar, "insert into public.care_logs (neighbourhood_id, cat_id, author_id, client_request_id, event_type, occurred_at) values ($1,$2,app.uid(),$3,'fed',now())", [nid, cats.mochi, uuid()]),
      "invalid",
    );
    const someFollowUp = (await catFollowUpsAdmin())[0];
    await expectCode(withUser(t.omar, (tx) => actOnFollowUp(tx, someFollowUp, "claim")), "not_found");
  });

  async function catFollowUpsAdmin(): Promise<string[]> {
    return (await withUser(t.aisha, (tx) => tx.rows<{ id: string }>("select id from public.follow_ups"))).map((r) => r.id);
  }

  it("identity, neighbourhood and timestamps are derived by the server", async () => {
    const spoofAuthor = (await direct(t.aisha, "select app.uid() as id"))[0].id as string;
    const rid = uuid();
    await direct(
      t.ben,
      `insert into public.care_logs (neighbourhood_id, cat_id, author_id, client_request_id, event_type, occurred_at)
       values ($1, $2, $3, $4, 'water', now() - interval '1 hour')`,
      [nid, cats.pepper, spoofAuthor, rid],
    );
    const row = (await direct(t.ben, "select author_id = app.uid() as mine, recorded_at > now() - interval '1 minute' as fresh, version from public.care_logs where client_request_id = $1", [rid]))[0];
    expect(row).toEqual({ mine: true, fresh: true, version: 1 });
  });

  it("columns outside the grant cannot be written (author, cat, timestamps, state)", async () => {
    await expectCode(direct(t.ben, "update public.care_logs set author_id = app.uid()"), "forbidden");
    await expectCode(direct(t.ben, "update public.care_logs set cat_id = $1", [cats.kaya]), "forbidden");
    await expectCode(direct(t.ben, "update public.follow_ups set state = 'resolved'"), "forbidden");
    await expectCode(direct(t.ben, "update public.cats set state = 'merged'"), "forbidden");
    await expectCode(direct(t.ben, "delete from public.care_logs"), "forbidden");
    await expectCode(direct(t.ben, "update public.memberships set role = 'moderator', verification = 'verified'"), "forbidden");
    await expectCode(direct(t.ben, "insert into public.memberships (user_id, neighbourhood_id, role) values (app.uid(), $1, 'moderator')", [nid]), "forbidden");
  });

  it("private tables are unreachable for the runtime role", async () => {
    for (const sql of ["select * from auth.users", "select * from auth.sessions", "select * from public.photo_embeddings", "select * from public.invites", "select * from app.rate_events", "select auth.get_login('aisha@demo.ranew.test')"]) {
      await expectCode(direct(t.mei, sql), "forbidden");
    }
    expect(Object.keys((await direct(t.mei, "select * from public.profiles limit 1"))[0])).toEqual(["user_id", "display_name", "created_at"]);
  });

  it("exact cat location: verified caretakers only — a moderator who is not verified gets nothing", async () => {
    expect(await withUser(t.aisha, (tx) => getCatLocation(tx, cats.mochi))).toMatchObject({ description: expect.stringContaining("bench") });
    expect(await withUser(t.mei, (tx) => getCatLocation(tx, cats.mochi))).not.toBeNull(); // verified moderator
    expect(await withUser(t.ben, (tx) => getCatLocation(tx, cats.mochi))).toBeNull(); // unverified member
    expect(await withUser(t.devi, (tx) => getCatLocation(tx, cats.mochi))).toBeNull(); // moderator, not verified
    expect(await direct(t.devi, "select * from public.cat_locations")).toHaveLength(0);
    expect(await direct(t.omar, "select * from public.cat_locations where cat_id = $1", [cats.mochi])).toHaveLength(0);
    await expectCode(withUser(t.ben, (tx) => setCatLocation(tx, cats.kopi, "By the drinks stall")), "forbidden");
    await expectCode(direct(t.devi, "insert into public.cat_locations (cat_id, neighbourhood_id, description, updated_by) values ($1, $2, 'x', app.uid())", [cats.kopi, nid]), "forbidden");
    await withUser(t.aisha, (tx) => setCatLocation(tx, cats.kopi, "By the drinks stall, behind the planter"));
    expect(await withUser(t.mei, (tx) => getCatLocation(tx, cats.kopi))).toMatchObject({ updatedByName: "Aisha" });
  });

  it("shared notes refuse addresses, coordinates, contacts and accusations on every write path", async () => {
    const bad = ["Fed near Blk 123", "at 1.30521, 103.82310", "call me 9123 4567", "he kicked the cat", "unit #12-345", "see www.example.com"];
    for (const note of bad) {
      await expectCode(withUser(t.ben, (tx) => logCare(tx, { catId: cats.kaya, requestId: uuid(), actions: [{ type: "seen" }], occurredAt: new Date(), directlySeen: true, note })), "invalid");
    }
    // direct write path
    await expectCode(direct(t.ben, "insert into public.care_logs (neighbourhood_id, cat_id, author_id, client_request_id, event_type, occurred_at, note) values (app.nid(), $1, app.uid(), $2, 'seen', now(), 'lives at Blk 77')", [cats.kaya, uuid()]), "invalid");
    await expectCode(withUser(t.ben, (tx) => openFollowUp(tx, { catId: cats.kaya, category: "other", note: "someone poisoned her" })), "invalid");
    const ok = await withUser(t.ben, (tx) => logCare(tx, { catId: cats.kaya, requestId: uuid(), actions: [{ type: "seen" }], occurredAt: new Date(), directlySeen: true, note: "Ate 2 pouches then went for a walk, limping slightly" }));
    expect(ok[0].note).toContain("limping");
  });

  it("the runtime role really is unprivileged", async () => {
    const c = new pg.Client({ connectionString: process.env.DATABASE_URL_APP });
    await c.connect();
    const r = (await c.query("select current_user, rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname = current_user")).rows[0];
    expect(r).toEqual({ current_user: "ranew_app", rolsuper: false, rolbypassrls: false, rolcreaterole: false });
    const owned = (await c.query("select count(*)::int as n from pg_tables where tableowner = current_user")).rows[0].n;
    expect(owned).toBe(0);
    await c.end();
  });
});
