// Gate 3: confidential reports, photo moderation, verification and merging, exercised against a real
// PostgreSQL database through the ordinary runtime role (ranew_app) with ordinary session tokens.
// Personas: reporter, unrelated member, verified caretaker, unverified moderator, verified moderator,
// and a moderator from a different neighbourhood.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { closePools } from "@/server/db";
import { getCat, getCatLocation, setCatLocation } from "@/server/domain/cats";
import { openFollowUp } from "@/server/domain/followups";
import { logCare, revision } from "@/server/domain/logs";
import { mergeCats, mergePreview, metrics, pendingVerifications, recentAudit } from "@/server/domain/moderation";
import { createPhoto, flagPhoto, getPhoto, heldPhotos, moderatePhoto, photoFeed, removeOwnPhoto, setLike } from "@/server/domain/photos";
import { getReport, myReports, reportQueue, submitReport, transitionReport, type ReportInput } from "@/server/domain/reports";
import { utimes } from "node:fs/promises";
import path from "node:path";
import { sweep } from "@/server/housekeeping";
import { getObject, newKey, putObject } from "@/server/storage";
import { admin, as, closeAdmin, expectCode, makeCat, makeNeighbourhood, makeUser, uuid, type TestUser } from "../helpers";

let n1: { id: string; zoneId: string };
let n2: { id: string; zoneId: string };
let reporter: TestUser, bystander: TestUser, carer: TestUser, modPlain: TestUser, modV: TestUser, outMod: TestUser;
let cat: string, otherCat: string;
let reportId: string;
let evidenceId: string;
let evidenceKey: string;
const PLACE = "Behind the blue recycling bins beside the east stairwell";

const count = async (u: TestUser, sql: string, params: unknown[] = []) => (await as(u, (tx) => tx.rows(sql, params))).length;
const report = (over: Partial<ReportInput> = {}): ReportInput => ({
  requestId: uuid(), type: "welfare", catId: cat, original: "The cat was limping badly near the benches this morning.",
  reviewed: "The cat was limping badly near the benches this morning.", descriptionSource: "original", observedAt: null,
  zoneId: n1.zoneId, urgency: "urgent", preciseLocation: null, evidenceIds: [], ...over,
});

beforeAll(async () => {
  n1 = await makeNeighbourhood();
  n2 = await makeNeighbourhood();
  reporter = await makeUser({ nid: n1.id });
  bystander = await makeUser({ nid: n1.id });
  carer = await makeUser({ nid: n1.id, verification: "verified" });
  modPlain = await makeUser({ nid: n1.id, role: "moderator" });
  modV = await makeUser({ nid: n1.id, role: "moderator", verification: "verified" });
  outMod = await makeUser({ nid: n2.id, role: "moderator", verification: "verified" });
  cat = await makeCat(n1.id, carer.id, "Biscuit", n1.zoneId);
  otherCat = await makeCat(n2.id, outMod.id, "Elsewhere", n2.zoneId);
});
afterAll(async () => {
  await closePools();
  await closeAdmin();
});

describe("submitting a confidential report", () => {
  it("stores the report, its protected location and its evidence once, even when retried", async () => {
    const jpeg = await sharp({ create: { width: 80, height: 80, channels: 3, background: "#886644" } }).jpeg().toBuffer();
    evidenceId = uuid();
    evidenceKey = newKey("e");
    await putObject(evidenceKey, jpeg);
    await as(reporter, (tx) => tx.exec(
      "insert into public.report_evidence (id, neighbourhood_id, uploader_id, object_key, width, height, bytes) values ($1, app.nid(), app.uid(), $2, 80, 80, $3)",
      [evidenceId, evidenceKey, jpeg.length]));

    const revBefore = await as(bystander, (tx) => revision(tx));
    const input = report({ preciseLocation: PLACE, evidenceIds: [evidenceId] });
    const first = await as(reporter, (tx) => submitReport(tx, input));
    const again = await as(reporter, (tx) => submitReport(tx, input));
    reportId = first.id;
    expect(first.created).toBe(true);
    expect(again).toEqual({ id: first.id, created: false });
    expect((await admin().query("select count(*)::int as n from public.reports where reporter_id = $1", [reporter.id])).rows[0].n).toBe(1);
    expect((await admin().query("select count(*)::int as n from public.report_status_history where report_id = $1", [reportId])).rows[0].n).toBe(1);
    // A private report must not nudge everyone's screens to refresh.
    expect(await as(bystander, (tx) => revision(tx))).toBe(revBefore);
  });

  it("takes identity, neighbourhood and status from the server, never from the client", async () => {
    const forger = await makeUser({ nid: n1.id });
    // a forged status column is not writable at all
    await expect(as(forger, (tx) => tx.exec(
      `insert into public.reports (neighbourhood_id, reporter_id, type, original_observation, reviewed_description, description_source, urgency, client_request_id, status)
       values (app.nid(), app.uid(), 'welfare', 'forged status text', 'forged status text', 'original', 'low', $1, 'closed')`, [uuid()]))).rejects.toThrow();
    // a forged reporter and neighbourhood are overwritten with the caller's own
    const rid = uuid();
    await as(forger, (tx) => tx.exec(
      `insert into public.reports (neighbourhood_id, reporter_id, type, original_observation, reviewed_description, description_source, urgency, client_request_id)
       values ($1, $2, 'welfare', 'forged report text', 'forged report text', 'original', 'low', $3)`, [n2.id, reporter.id, rid]));
    const row = (await admin().query("select reporter_id, neighbourhood_id, status, version from public.reports where client_request_id = $1", [rid])).rows[0];
    expect(row).toEqual({ reporter_id: forger.id, neighbourhood_id: n1.id, status: "new", version: 1 });
    expect((await admin().query("select count(*)::int as n from public.reports where neighbourhood_id = $1", [n2.id])).rows[0].n).toBe(0);
  });

  it("refuses a cat from another neighbourhood", async () => {
    await expect(as(reporter, (tx) => submitReport(tx, report({ catId: otherCat })))).rejects.toThrow();
  });

  it("refuses evidence that someone else uploaded", async () => {
    const id = uuid();
    const someoneElse = await makeUser({ nid: n1.id });
    await as(someoneElse, (tx) => tx.exec(
      "insert into public.report_evidence (id, neighbourhood_id, uploader_id, object_key, width, height, bytes) values ($1, app.nid(), app.uid(), $2, 80, 80, 10)", [id, newKey("e")]));
    await expectCode(as(reporter, (tx) => submitReport(tx, report({ evidenceIds: [id] }))), "invalid");
  });
});

describe("who can read a report", () => {
  it("reporter: narrative, receipt and updates — but no moderator notes or history", async () => {
    const r = await as(reporter, (tx) => getReport(tx, reportId));
    expect(r).toMatchObject({ mine: true, status: "new", viewerIsModerator: false, history: [], notes: [] });
    expect(r!.evidence).toEqual([evidenceId]);
    expect((await as(reporter, (tx) => myReports(tx))).map((x) => x.id)).toContain(reportId);
    // precise location needs report access AND verification: this reporter is not verified
    expect(r!.preciseLocation).toBeNull();
    expect(r!.locationHidden).toBe(true);
  });

  it("unrelated member: nothing, by any route", async () => {
    expect(await as(bystander, (tx) => getReport(tx, reportId))).toBeNull();
    expect(await as(bystander, (tx) => myReports(tx))).toEqual([]);
    await expectCode(as(bystander, (tx) => reportQueue(tx)), "forbidden");
    for (const table of ["reports", "report_locations", "report_evidence", "report_updates", "report_notes", "report_status_history"]) {
      expect(await count(bystander, `select 1 from public.${table}`), table).toBe(0);
    }
  });

  it("verified caretaker who is not a moderator: nothing, including the precise location", async () => {
    expect(await as(carer, (tx) => getReport(tx, reportId))).toBeNull();
    expect(await count(carer, "select 1 from public.report_locations")).toBe(0);
    expect(await count(carer, "select 1 from public.report_evidence")).toBe(0);
  });

  it("unverified moderator: the report and evidence, but not the precise location", async () => {
    expect((await as(modPlain, (tx) => reportQueue(tx))).map((x) => x.id)).toContain(reportId);
    const r = await as(modPlain, (tx) => getReport(tx, reportId));
    expect(r).toMatchObject({ mine: false, viewerIsModerator: true, preciseLocation: null, locationHidden: true });
    expect(r!.evidence).toEqual([evidenceId]);
    expect(await count(modPlain, "select 1 from public.report_locations")).toBe(0);
  });

  it("verified moderator: everything, including the precise location", async () => {
    const r = await as(modV, (tx) => getReport(tx, reportId));
    expect(r).toMatchObject({ preciseLocation: PLACE, locationHidden: false, viewerIsModerator: true });
  });

  it("moderator of another neighbourhood: nothing, and cannot act on it", async () => {
    expect(await as(outMod, (tx) => getReport(tx, reportId))).toBeNull();
    expect(await as(outMod, (tx) => reportQueue(tx))).toEqual([]);
    for (const table of ["reports", "report_locations", "report_evidence", "report_updates", "report_notes", "report_status_history"]) {
      expect(await count(outMod, `select 1 from public.${table}`), table).toBe(0);
    }
    await expectCode(as(outMod, (tx) => transitionReport(tx, reportId, "reviewing", "not mine to touch", 1, false)), "not_found");
    await expectCode(as(outMod, (tx) => tx.exec("select api.report_add_note($1, 'outside note')", [reportId])), "not_found");
  });

  it("evidence bytes are reachable only through the access-checked lookup", async () => {
    // The media route selects the storage key with the caller's own credentials, then reads the private object.
    const key = (u: TestUser) => as(u, (tx) => tx.one<{ object_key: string }>("select object_key from public.report_evidence where id = $1", [evidenceId]));
    expect(await key(bystander)).toBeNull();
    expect(await key(carer)).toBeNull();
    expect(await key(outMod)).toBeNull();
    expect((await key(reporter))?.object_key).toBe(evidenceKey);
    expect((await key(modPlain))?.object_key).toBe(evidenceKey);
    expect((await getObject(evidenceKey))?.length).toBeGreaterThan(100);
    expect(evidenceKey).not.toMatch(/report|biscuit|limp/i); // opaque key: nothing about the content
  });

  it("reports never appear in shared counts or metrics", async () => {
    const names = (await as(modPlain, (tx) => metrics(tx))).map((m) => m.name);
    expect(names.some((n) => n.startsWith("report"))).toBe(false);
    const c = await as(bystander, (tx) => getCat(tx, cat, new Date()));
    expect(JSON.stringify(c)).not.toMatch(/limping badly/);
  });
});

describe("limits and housekeeping", () => {
  it("rate limits are per person and per action, enforced in the database", async () => {
    const results: boolean[] = [];
    for (let i = 0; i < 4; i++) results.push((await as(bystander, (tx) => tx.one<{ ok: boolean }>("select api.rate_check('test_action', 3, 600) as ok")))!.ok);
    expect(results).toEqual([true, true, true, false]);
    expect((await as(bystander, (tx) => tx.one<{ ok: boolean }>("select api.rate_check('another_action', 3, 600) as ok")))!.ok).toBe(true);
    expect((await as(carer, (tx) => tx.one<{ ok: boolean }>("select api.rate_check('test_action', 3, 600) as ok")))!.ok).toBe(true);
    await expect(as(bystander, (tx) => tx.rows("select * from app.rate_events"))).rejects.toThrow(); // not readable or resettable by the app role
  });

  it("the sweep deletes stored files the database no longer knows about, but never a fresh upload", async () => {
    const stale = newKey("p"), fresh = newKey("p");
    await putObject(stale, Buffer.from("orphan"));
    await putObject(fresh, Buffer.from("just uploaded"));
    const hourAgo = new Date(Date.now() - 60 * 60_000);
    await utimes(path.join(process.env.STORAGE_DIR!, stale), hourAgo, hourAgo);
    const { orphans } = await sweep();
    expect(orphans).toBeGreaterThanOrEqual(1);
    expect(await getObject(stale)).toBeNull();
    expect((await getObject(fresh))?.toString()).toBe("just uploaded");
    expect(await getObject(evidenceKey)).not.toBeNull(); // a file the database knows about is kept, however old
  });
});

describe("impact counters", () => {
  it("counts repeat-feeding warnings as names only, readable by this neighbourhood's moderators and nobody else", async () => {
    await as(bystander, (tx) => tx.exec("select api.track('repeat_feed_warning_shown')"));
    await as(bystander, (tx) => tx.exec("select api.track('repeat_feed_warning_shown')"));
    await as(carer, (tx) => tx.exec("select api.track('repeat_feed_logged_anyway')"));
    await as(bystander, (tx) => tx.exec("select api.track('not_a_real_metric')")); // ignored, never an error for the user
    const rows = await as(modPlain, (tx) => metrics(tx));
    expect(rows.find((r) => r.name === "repeat_feed_warning_shown")).toMatchObject({ events: 2, people: 1 });
    expect(rows.find((r) => r.name === "repeat_feed_logged_anyway")).toMatchObject({ events: 1, people: 1 });
    expect(rows.some((r) => r.name === "not_a_real_metric")).toBe(false);
    await expect(as(bystander, (tx) => metrics(tx))).rejects.toThrow(); // members cannot read counts
    expect((await as(outMod, (tx) => metrics(tx))).some((r) => r.name.startsWith("repeat_feed"))).toBe(false); // another neighbourhood sees none of it
    await expect(as(bystander, (tx) => tx.rows("select * from public.metric_events"))).rejects.toThrow(); // the table itself is unreachable
  });
});

describe("moderator workflow", () => {
  it("members cannot change a report's status, through the API or directly", async () => {
    await expectCode(as(reporter, (tx) => transitionReport(tx, reportId, "reviewing", "let me do it", 1, false)), "forbidden");
    await expect(as(reporter, (tx) => tx.exec("update public.reports set status = 'closed' where id = $1", [reportId]))).rejects.toThrow();
    await expect(as(modPlain, (tx) => tx.exec("update public.reports set status = 'closed' where id = $1", [reportId]))).rejects.toThrow();
    expect((await admin().query("select status from public.reports where id = $1", [reportId])).rows[0].status).toBe("new");
  });

  it("requires a reason, a valid transition and a current version", async () => {
    await expectCode(as(modPlain, (tx) => transitionReport(tx, reportId, "reviewing", " ", 1, false)), "invalid");
    await expectCode(as(modPlain, (tx) => transitionReport(tx, reportId, "closed", "skipping ahead", 1, false)), "invalid");
    await expectCode(as(modPlain, (tx) => transitionReport(tx, reportId, "reviewing", "stale copy", 7, false)), "conflict");
  });

  it("two moderators acting at once: exactly one wins, the other is told it changed", async () => {
    const results = await Promise.allSettled([
      as(modPlain, (tx) => transitionReport(tx, reportId, "reviewing", "Picking this up now", 1, false)),
      as(modV, (tx) => transitionReport(tx, reportId, "reviewing", "I will take this one", 1, false)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((lost.reason as { code?: string }).code).toBe("conflict");
    expect((await admin().query("select status, version from public.reports where id = $1", [reportId])).rows[0]).toMatchObject({ status: "reviewing", version: 2 });
  });

  it("a referral needs a person to confirm it was made", async () => {
    await expectCode(as(modPlain, (tx) => transitionReport(tx, reportId, "referred", "Passed to the welfare society", 2, false)), "invalid");
    expect(await as(modPlain, (tx) => transitionReport(tx, reportId, "referred", "Passed to the welfare society", 2, true))).toBe(3);
    await expectCode(as(modPlain, (tx) => transitionReport(tx, reportId, "reviewing", "going backwards", 3, false)), "invalid");
  });

  it("internal notes stay with moderators; reporter updates reach the reporter", async () => {
    await as(modPlain, (tx) => tx.exec("select api.report_add_note($1, $2)", [reportId, "Internal: spoke with the vet clinic receptionist."]));
    await as(modPlain, (tx) => tx.exec("select api.report_add_update($1, $2)", [reportId, "Thank you. A caretaker checked on the cat this afternoon."]));
    const mine = await as(reporter, (tx) => getReport(tx, reportId));
    expect(mine!.status).toBe("referred");
    expect(mine!.updates_list.map((u) => u.body)).toEqual(["Thank you. A caretaker checked on the cat this afternoon."]);
    expect(mine!.notes).toEqual([]);
    expect(mine!.history).toEqual([]);
    expect(await count(reporter, "select 1 from public.report_notes")).toBe(0);
    expect(await count(reporter, "select 1 from public.report_status_history")).toBe(0);
    const mod = await as(modV, (tx) => getReport(tx, reportId));
    expect(mod!.notes).toHaveLength(1);
    expect(mod!.history.map((h) => h.to)).toEqual(["new", "reviewing", "referred"]);
  });

  it("an update to the reporter cannot carry contact details", async () => {
    await expectCode(as(modPlain, (tx) => tx.exec("select api.report_add_update($1, $2)", [reportId, "Call me on 9123 4567 to discuss."])), "invalid");
  });

  it("members cannot write notes or updates", async () => {
    await expectCode(as(reporter, (tx) => tx.exec("select api.report_add_note($1, 'my own note')", [reportId])), "forbidden");
    await expect(as(reporter, (tx) => tx.exec("insert into public.report_updates (report_id, body, author_id) values ($1, 'fake update', app.uid())", [reportId]))).rejects.toThrow();
  });

  it("closing and reopening are recorded in the audit log, which only moderators can read", async () => {
    expect(await as(modV, (tx) => transitionReport(tx, reportId, "closed", "Cat seen walking normally", 3, false))).toBe(4);
    expect(await as(modV, (tx) => transitionReport(tx, reportId, "reviewing", "New information arrived", 4, false))).toBe(5);
    const audit = await as(modV, (tx) => recentAudit(tx, 50));
    expect(audit.filter((a) => a.action === "report.status").length).toBeGreaterThanOrEqual(4);
    expect(await count(bystander, "select 1 from public.audit_events")).toBe(0);
    expect(await count(outMod, "select 1 from public.audit_events where neighbourhood_id = $1", [n1.id])).toBe(0);
    await expect(as(modV, (tx) => tx.exec("delete from public.audit_events"))).rejects.toThrow();
  });
});

describe("verification", () => {
  let requestId: string;
  it("exact cat locations: verified caretakers only — being a moderator is not enough", async () => {
    await as(carer, (tx) => setCatLocation(tx, cat, "Under the stairs by the bike rack"));
    expect((await as(carer, (tx) => getCatLocation(tx, cat)))?.description).toBe("Under the stairs by the bike rack");
    expect(await as(modV, (tx) => getCatLocation(tx, cat))).not.toBeNull();
    expect(await as(bystander, (tx) => getCatLocation(tx, cat))).toBeNull();
    expect(await as(modPlain, (tx) => getCatLocation(tx, cat))).toBeNull();
    expect(await as(outMod, (tx) => getCatLocation(tx, cat))).toBeNull();
    await expectCode(as(modPlain, (tx) => setCatLocation(tx, cat, "somewhere else")), "forbidden");
  });

  it("a member asks once; a second request while pending is refused", async () => {
    requestId = (await as(bystander, (tx) => tx.one<{ id: string }>("select api.request_verification($1) as id", ["I feed the cats most evenings"])))!.id;
    await expectCode(as(bystander, (tx) => tx.exec("select api.request_verification('again')")), "conflict");
    expect((await as(modPlain, (tx) => pendingVerifications(tx))).map((r) => r.id)).toContain(requestId);
  });

  it("nobody can grant it to themselves, directly or through the API", async () => {
    await expect(as(bystander, (tx) => tx.exec("update public.memberships set verification = 'verified' where user_id = app.uid()"))).rejects.toThrow();
    await expect(as(bystander, (tx) => tx.exec("update public.memberships set role = 'moderator' where user_id = app.uid()"))).rejects.toThrow();
    await expectCode(as(bystander, (tx) => tx.exec("select api.decide_verification($1, true, 'approve myself')", [requestId])), "forbidden");
    const own = (await as(modPlain, (tx) => tx.one<{ id: string }>("select api.request_verification($1) as id", ["moderator asking"])))!.id;
    await expectCode(as(modPlain, (tx) => tx.exec("select api.decide_verification($1, true, 'approve myself')", [own])), "forbidden");
    expect((await admin().query("select verification from public.memberships where user_id = $1", [modPlain.id])).rows[0].verification).toBe("pending");
  });

  it("a moderator from another neighbourhood cannot decide it", async () => {
    await expectCode(as(outMod, (tx) => tx.exec("select api.decide_verification($1, true, 'outside approval')", [requestId])), "not_found");
  });

  it("approval takes effect at once, is audited, and revocation removes access at once", async () => {
    await expectCode(as(modV, (tx) => tx.exec("select api.decide_verification($1, true, '')", [requestId])), "invalid");
    await as(modV, (tx) => tx.exec("select api.decide_verification($1, true, 'Known to the feeding group')", [requestId]));
    expect(await as(bystander, (tx) => getCatLocation(tx, cat))).not.toBeNull(); // same session, no re-login
    await expectCode(as(modV, (tx) => tx.exec("select api.decide_verification($1, false, 'changed my mind')", [requestId])), "conflict");

    const membership = (await admin().query("select id from public.memberships where user_id = $1", [bystander.id])).rows[0].id as string;
    await expectCode(as(carer, (tx) => tx.exec("select api.revoke_verification($1, 'not a moderator')", [membership])), "forbidden");
    await as(modV, (tx) => tx.exec("select api.revoke_verification($1, 'Moved away from the estate')", [membership]));
    expect(await as(bystander, (tx) => getCatLocation(tx, cat))).toBeNull();
    await expectCode(as(bystander, (tx) => setCatLocation(tx, cat, "back door")), "forbidden");
    const actions = (await as(modV, (tx) => recentAudit(tx, 50))).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["verification.requested", "verification.approved", "verification.revoked"]));
  });

  it("a moderator cannot revoke their own verification record", async () => {
    const mine = (await admin().query("select id from public.memberships where user_id = $1", [modV.id])).rows[0].id as string;
    await expectCode(as(modV, (tx) => tx.exec("select api.revoke_verification($1, 'self service')", [mine])), "forbidden");
  });
});

describe("photos: likes, flags, removal", () => {
  let photoId: string;
  const newPhoto = async (owner: TestUser, over: { caption?: string } = {}) => {
    const id = uuid();
    const keys = [newKey("p"), newKey("t")];
    for (const k of keys) await putObject(k, Buffer.from("not a real image, only a stored object"));
    await as(owner, (tx) => createPhoto(tx, {
      id, catId: cat, purpose: "feed", visibility: "neighbourhood", isReference: false, objectKey: keys[0], thumbKey: keys[1],
      width: 800, height: 600, bytes: 1234, caption: over.caption ?? "Biscuit by the planter", captionSource: "manual", reviewedByOwner: true,
    }));
    return { id, keys };
  };

  it("members of the neighbourhood see and like a shared photo; outsiders see nothing", async () => {
    photoId = (await newPhoto(carer)).id;
    expect((await as(bystander, (tx) => photoFeed(tx))).map((p) => p.id)).toContain(photoId);
    expect(await as(bystander, (tx) => setLike(tx, photoId, true))).toEqual({ likes: 1, likedByMe: true });
    expect(await as(bystander, (tx) => setLike(tx, photoId, true))).toEqual({ likes: 1, likedByMe: true });
    expect(await as(reporter, (tx) => setLike(tx, photoId, true))).toEqual({ likes: 2, likedByMe: true });
    expect(await as(bystander, (tx) => setLike(tx, photoId, false))).toEqual({ likes: 1, likedByMe: false });
    expect(await as(outMod, (tx) => getPhoto(tx, photoId))).toBeNull();
    expect((await as(outMod, (tx) => photoFeed(tx))).map((p) => p.id)).not.toContain(photoId);
    await expect(as(outMod, (tx) => setLike(tx, photoId, true))).rejects.toThrow();
    // nobody can like on someone else's behalf: the server stamps the liker
    await as(bystander, (tx) => tx.exec("insert into public.photo_likes (photo_id, user_id) values ($1, $2)", [photoId, reporter.id])); // stamped as bystander's own like
    const likers = (await admin().query("select user_id from public.photo_likes where photo_id = $1 order by user_id", [photoId])).rows.map((r) => r.user_id);
    expect(likers).toEqual([bystander.id, reporter.id].sort());
    await as(bystander, (tx) => setLike(tx, photoId, false));
  });

  it("captions pass through the shared-text guard even on a direct write", async () => {
    await expectCode(newPhoto(carer, { caption: "Lives at Blk 123 #04-567, call 9123 4567" }), "invalid");
    await expect(as(carer, (tx) => tx.exec("update public.photos set caption = 'He kicked the cat, he is an abuser' where id = $1", [photoId]))).rejects.toThrow();
  });

  it("only the owner can remove their photo", async () => {
    await expectCode(as(bystander, (tx) => removeOwnPhoto(tx, photoId)), "not_found");
    const mine = await newPhoto(reporter);
    expect((await as(reporter, (tx) => removeOwnPhoto(tx, mine.id))).sort()).toEqual([...mine.keys].sort());
    expect(await as(reporter, (tx) => getPhoto(tx, mine.id))).toBeNull();
  });

  it("one flag hides a photo until a moderator decides; members cannot moderate", async () => {
    await as(bystander, (tx) => flagPhoto(tx, photoId, "face_or_person"));
    expect((await as(reporter, (tx) => photoFeed(tx))).map((p) => p.id)).not.toContain(photoId);
    const held = await as(modPlain, (tx) => heldPhotos(tx));
    expect(held.find((p) => p.id === photoId)?.flags.map((f) => f.reason)).toEqual(["face_or_person"]);
    await expectCode(as(bystander, (tx) => moderatePhoto(tx, photoId, "restore", "looks fine to me")), "forbidden");
    await expectCode(as(outMod, (tx) => moderatePhoto(tx, photoId, "remove", "not my area")), "not_found");
    await expectCode(as(modPlain, (tx) => moderatePhoto(tx, photoId, "restore", "")), "invalid");
    // while it is held, the cat's profile picture is never the hidden photo
    expect((await as(reporter, (tx) => getCat(tx, cat, new Date())))?.portraitPhotoId ?? null).not.toBe(photoId);
    await as(modPlain, (tx) => moderatePhoto(tx, photoId, "restore", "No person visible"));
    expect((await as(reporter, (tx) => photoFeed(tx))).map((p) => p.id)).toContain(photoId);
    // once restored it can serve as the picture again: a cat with a shared photo is never shown blank
    expect((await as(reporter, (tx) => getCat(tx, cat, new Date())))?.portraitPhotoId).toBeTruthy();
  });

  it("moderator removal takes it out everywhere and is audited", async () => {
    const keys = await as(modPlain, (tx) => moderatePhoto(tx, photoId, "remove", "Shows a door number"));
    expect(keys).toHaveLength(2);
    expect(await as(carer, (tx) => getPhoto(tx, photoId))).toBeNull();
    expect((await as(carer, (tx) => photoFeed(tx))).map((p) => p.id)).not.toContain(photoId);
    const actions = (await as(modPlain, (tx) => recentAudit(tx, 50))).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["photo.flagged", "photo.restore", "photo.remove"]));
  });

  it("embeddings are never readable by the app role", async () => {
    await expect(as(modV, (tx) => tx.rows("select * from public.photo_embeddings"))).rejects.toThrow();
  });
});

describe("merging duplicate cats", () => {
  let source: string, target: string;
  const versions = async () => {
    const r = await admin().query("select id, version from public.cats where id in ($1, $2)", [source, target]);
    return Object.fromEntries(r.rows.map((x) => [x.id, x.version])) as Record<string, number>;
  };
  const counts = async (id: string) => (await admin().query(
    `select (select count(*) from public.care_logs where cat_id = $1)::int as logs,
            (select count(*) from public.follow_ups where cat_id = $1)::int as follow_ups,
            (select count(*) from public.reports where cat_id = $1)::int as reports`, [id])).rows[0];

  beforeAll(async () => {
    source = await makeCat(n1.id, carer.id, "Marmalade", n1.zoneId);
    target = await makeCat(n1.id, carer.id, "Orange Boy", n1.zoneId);
    const now = new Date();
    await as(carer, (tx) => logCare(tx, { requestId: uuid(), catId: source, actions: [{ type: "fed" }, { type: "water" }], occurredAt: now, directlySeen: true, note: null }, now));
    await as(carer, (tx) => openFollowUp(tx, { catId: source, category: "moving_oddly", note: null }));
    await as(reporter, (tx) => submitReport(tx, report({ catId: source })));
  });

  it("only this neighbourhood's moderators can preview, and the preview has no confidential totals", async () => {
    await expectCode(as(carer, (tx) => mergePreview(tx, source, target)), "forbidden");
    await expectCode(as(outMod, (tx) => mergePreview(tx, source, target)), "not_found");
    await expectCode(as(modPlain, (tx) => mergePreview(tx, source, otherCat)), "not_found");
    await expectCode(as(modPlain, (tx) => mergePreview(tx, source, source)), "invalid");
    const p = await as(modPlain, (tx) => mergePreview(tx, source, target));
    expect(p).toEqual({ care_logs: 2, photos: 0, follow_ups: 1 });
    expect(Object.keys(p).join(",")).not.toMatch(/report/);
  });

  it("a failure half-way rolls everything back", async () => {
    const v = await versions();
    await expectCode(as(modPlain, (tx) => tx.exec("select api.merge_cats($1, $2, '{}'::jsonb, $3, $4, true)", [source, target, v[source], v[target]])), "conflict");
    expect(await counts(source)).toEqual({ logs: 2, follow_ups: 1, reports: 1 });
    expect(await counts(target)).toEqual({ logs: 0, follow_ups: 0, reports: 0 });
    expect((await admin().query("select state from public.cats where id = $1", [source])).rows[0].state).toBe("active");
    expect((await admin().query("select count(*)::int as n from public.cat_merges where source_cat_id = $1", [source])).rows[0].n).toBe(0);
  });

  it("a stale copy of either profile is refused", async () => {
    const v = await versions();
    await expectCode(as(modPlain, (tx) => mergeCats(tx, source, target, {}, v[source] + 5, v[target])), "conflict");
    await expectCode(as(carer, (tx) => mergeCats(tx, source, target, {}, v[source], v[target])), "forbidden");
  });

  it("merges atomically, keeps the chosen fields, redirects the old profile and records an audit entry", async () => {
    const v = await versions();
    const kept = await as(modPlain, (tx) => mergeCats(tx, source, target, { name: "source" }, v[source], v[target]));
    expect(kept).toBe(target);
    expect(await counts(target)).toEqual({ logs: 2, follow_ups: 1, reports: 1 });
    expect(await counts(source)).toEqual({ logs: 0, follow_ups: 0, reports: 0 });
    const survivor = await as(bystander, (tx) => getCat(tx, target, new Date()));
    expect(survivor).toMatchObject({ name: "Marmalade", state: "active" });
    expect(survivor!.aliases).toContain("Orange Boy");
    expect((await as(bystander, (tx) => tx.one<{ id: string }>("select api.resolve_cat($1) as id", [source])))?.id).toBe(target);
    const record = (await admin().query("select moved, merged_by from public.cat_merges where source_cat_id = $1", [source])).rows[0];
    expect(record.moved).toEqual({ care_logs: 2, photos: 0, follow_ups: 1 }); // no report count stored either
    expect(record.merged_by).toBe(modPlain.id);
    expect((await as(modPlain, (tx) => recentAudit(tx, 10))).map((a) => a.action)).toContain("cat.merged");
  });

  it("cannot be merged twice", async () => {
    const v = await versions();
    await expectCode(as(modPlain, (tx) => mergeCats(tx, source, target, {}, v[source], v[target])), "conflict");
    await expectCode(as(modPlain, (tx) => mergePreview(tx, source, target)), "not_found");
  });
});
