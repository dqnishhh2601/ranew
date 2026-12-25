// A guest's report and a caretaker's answer, checked through the runtime role with real session tokens: what
// passes here is what the database enforces, not what the pages happen to show.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoSignIn, guestSignIn } from "@/server/auth";
import { closePools, withUser } from "@/server/db";
import { loadHome } from "@/server/domain/home";
import { revision } from "@/server/domain/logs";
import { checkReport, getReport, guestReportsToAnswer, guestReportsWaiting, myReports, reportQueue, submitReport, transitionReport, type ReportInput } from "@/server/domain/reports";
import { seedDemo } from "../../scripts/lib/seed-demo";
import { admin, closeAdmin, expectCode, uuid } from "../helpers";

const CFG = { timeZone: "Asia/Singapore", notSeenHours: 72, feedCheckHour: 0 };
let cats: Record<string, string>;
let nid: string;
let g1: string, g2: string, aisha: string, ben: string, devi: string, mei: string, omar: string;
let welfare: string, abuse: string;
const TEXT = "The orange cat by the benches was limping on its back leg this morning.";

const input = (over: Partial<ReportInput> = {}): ReportInput => ({
  requestId: uuid(), type: "welfare", catId: cats.ginger, original: TEXT, reviewed: TEXT, descriptionSource: "original",
  observedAt: null, zoneId: null, urgency: "normal", preciseLocation: null, evidenceIds: [], ...over,
});
const send = (token: string, over: Partial<ReportInput> = {}) => withUser(token, (tx) => submitReport(tx, input(over)));
const readable = async (token: string) => (await withUser(token, (tx) => tx.rows<{ id: string }>("select id from public.reports"))).map((r) => r.id);
const row = async (id: string) => (await admin().query("select * from public.reports where id = $1", [id])).rows[0];
const updates = async (token: string, id: string) => (await withUser(token, (tx) => getReport(tx, id)))!.updates_list.map((u) => u.body);

beforeAll(async () => {
  const seeded = await seedDemo(process.env.RANEW_TEST_DB ?? "ranew_test", { withPhotos: false, feedCheckHour: 0 });
  cats = seeded.cats;
  nid = seeded.neighbourhoodId;
  g1 = (await guestSignIn()).token;
  g2 = (await guestSignIn()).token;
  aisha = (await demoSignIn("aisha")).token;   // member, verified caretaker
  ben = (await demoSignIn("ben")).token;       // member, not verified
  devi = (await demoSignIn("devi")).token;     // moderator, not verified
  mei = (await demoSignIn("mei")).token;       // moderator, verified
  omar = (await demoSignIn("omar")).token;     // moderator of another neighbourhood
});
afterAll(async () => {
  await closePools();
  await closeAdmin();
});

describe("a guest sends a report", () => {
  it("is stored once, marked as a guest's by the database, in the guest's own words", async () => {
    const rid = uuid();
    const first = await send(g1, { requestId: rid, reviewed: "A rewritten version the browser claims was reviewed.", descriptionSource: "helper" });
    const again = await send(g1, { requestId: rid });
    expect(first.created).toBe(true);
    expect(again).toEqual({ id: first.id, created: false });
    welfare = first.id;
    const r = await row(welfare);
    expect(r).toMatchObject({ from_guest: true, status: "new", neighbourhood_id: nid, type: "welfare", description_source: "original", reviewed_description: TEXT, original_observation: TEXT, check_by: null, check_outcome: null });
    const mine = await withUser(g1, (tx) => myReports(tx));
    expect(mine.map((m) => m.id)).toEqual([welfare]);
    expect(mine[0]).toMatchObject({ mine: true, fromGuest: true, check: { state: "open", byMe: false, byName: null, outcome: null } });
  });

  it("the browser cannot say whether it is a guest's report, or pre-fill a caretaker's answer", async () => {
    const insert = (cols: string, vals: string) => withUser(g1, (tx) => tx.exec(
      `insert into public.reports (neighbourhood_id, reporter_id, type, original_observation, reviewed_description, client_request_id${cols})
       values (app.nid(), app.uid(), 'welfare', 'Another observation in words.', 'Another observation in words.', gen_random_uuid()${vals})`));
    await expect(insert(", from_guest", ", false")).rejects.toThrow();
    await expect(insert(", check_outcome, check_done_at", ", 'seen_ok', now()")).rejects.toThrow();
    await expect(withUser(g1, (tx) => tx.exec("update public.reports set from_guest = false where id = $1", [welfare]))).rejects.toThrow();
    // an account holder's report is never marked as a guest's, whatever is sent
    const member = await send(ben, { catId: cats.kopi });
    expect(await row(member.id)).toMatchObject({ from_guest: false });
  });

  it("words only: no exact place and no photo", async () => {
    await expect(send(g1, { preciseLocation: "Under the second bench past the gate" })).rejects.toThrow();
    await expect(withUser(g1, (tx) => tx.exec(
      "insert into public.report_evidence (id, neighbourhood_id, uploader_id, object_key, width, height, bytes) values (gen_random_uuid(), app.nid(), app.uid(), 'e/guest', 10, 10, 10)"))).rejects.toThrow();
    expect((await admin().query("select count(*)::int as n from public.report_locations l join public.reports r on r.id = l.report_id where r.from_guest")).rows[0].n).toBe(0);
    // the refused attempt above left no report behind either
    expect((await withUser(g1, (tx) => myReports(tx))).length).toBe(1);
  });

  it("contact details, links, coordinates and addresses are refused; plain observations are not", async () => {
    for (const bad of ["Call me on 9123 4567 about the cat.", "See https://example.com/cat for a photo.", "It was at 1.4291, 103.8354 this morning.", "The cat is outside block 765 every night."]) {
      await expectCode(send(g2, { original: bad, reviewed: bad }), "invalid");
    }
    expect((await withUser(g2, (tx) => myReports(tx))).length).toBe(0);
    // words that the shared-note filter treats as an accusation are what a report is for
    const ok = await send(g2, { type: "possible_abuse", catId: null, original: "I saw someone kick at a cat near the car park.", reviewed: "x".repeat(10) });
    abuse = ok.id;
    expect(await row(abuse)).toMatchObject({ from_guest: true, type: "possible_abuse", reviewed_description: "I saw someone kick at a cat near the car park." });
  });

  it("a guest can only report into the demo neighbourhood it was issued for", async () => {
    const other = (await admin().query("select id from public.neighbourhoods where id <> $1 limit 1", [nid])).rows[0].id as string;
    await expect(withUser(g1, (tx) => tx.exec(
      `insert into public.reports (neighbourhood_id, reporter_id, type, original_observation, reviewed_description, client_request_id)
       values ($1, app.uid(), 'other', 'Sent somewhere else.', 'Sent somewhere else.', gen_random_uuid())`, [other]))).resolves.toBeDefined();
    // the neighbourhood is stamped by the database, so the row landed in the demo neighbourhood, not the one named
    expect((await admin().query("select count(*)::int as n from public.reports where neighbourhood_id = $1 and from_guest", [other])).rows[0].n).toBe(0);
  });
});

describe("who can read a guest's report", () => {
  it("the guest who sent it, and no other guest", async () => {
    expect(await readable(g1)).toContain(welfare);
    expect(await readable(g1)).not.toContain(abuse);
    expect(await readable(g2)).toContain(abuse);
    expect(await readable(g2)).not.toContain(welfare);
    expect(await withUser(g2, (tx) => getReport(tx, welfare))).toBeNull();
  });

  it("verified caretakers read it, except a possible-abuse report; an unverified member and an outsider read nothing", async () => {
    const a = await readable(aisha);
    expect(a).toContain(welfare);
    expect(a).not.toContain(abuse);
    // every report Aisha can read is a guest's: account holders' reports are as private as before
    const kinds = await withUser(aisha, (tx) => tx.rows<{ from_guest: boolean; type: string }>("select from_guest, type from public.reports"));
    expect(kinds.length).toBeGreaterThan(0);
    expect(kinds.every((k) => k.from_guest && k.type !== "possible_abuse")).toBe(true);
    expect(await readable(ben)).not.toContain(welfare);
    expect((await readable(ben)).every((id) => id !== abuse)).toBe(true);
    expect(await readable(omar)).toEqual([]);
    expect(await withUser(ben, (tx) => guestReportsToAnswer(tx))).toEqual([]);
    expect(await withUser(g1, (tx) => guestReportsToAnswer(tx))).toEqual([]);
    expect(await withUser(g1, (tx) => guestReportsWaiting(tx))).toBe(0);
  });

  it("moderators read both, labelled as from a guest; internal notes and history stay with moderators", async () => {
    for (const mod of [devi, mei]) {
      const q = await withUser(mod, (tx) => reportQueue(tx));
      expect(q.find((r) => r.id === welfare)).toMatchObject({ fromGuest: true, mine: false });
      expect(q.find((r) => r.id === abuse)).toMatchObject({ fromGuest: true });
    }
    await withUser(mei, (tx) => tx.exec("select api.report_add_note($1, 'Internal: seen by the moderators.')", [welfare]));
    for (const token of [g1, aisha]) {
      expect(await withUser(token, (tx) => tx.rows("select 1 from public.report_notes"))).toHaveLength(0);
      expect(await withUser(token, (tx) => tx.rows("select 1 from public.report_status_history"))).toHaveLength(0);
    }
    const list = await withUser(aisha, (tx) => guestReportsToAnswer(tx));
    expect(list.find((r) => r.id === welfare)).toMatchObject({ text: TEXT, catName: "Ginger", check: { state: "open" } });
    expect(list.some((r) => r.id === abuse)).toBe(false);
    expect(await withUser(aisha, (tx) => guestReportsWaiting(tx))).toBe(list.filter((r) => r.check.state === "open").length);
  });
});

describe("a caretaker answers", () => {
  it("only a verified caretaker or a moderator can take a report, and never the guest", async () => {
    await expectCode(withUser(ben, (tx) => checkReport(tx, welfare, "take", null)), "forbidden");
    await expectCode(withUser(g1, (tx) => checkReport(tx, welfare, "take", null)), "forbidden");
    await expectCode(withUser(omar, (tx) => checkReport(tx, welfare, "take", null)), "not_found");
    // direct writes are closed too
    await expect(withUser(aisha, (tx) => tx.exec("update public.reports set check_by = app.uid() where id = $1", [welfare]))).rejects.toThrow();
    expect(await row(welfare)).toMatchObject({ check_by: null, status: "new" });
  });

  it("taking it moves it to reviewing and tells the guest, without naming the caretaker", async () => {
    const v = await withUser(aisha, (tx) => checkReport(tx, welfare, "take", null));
    expect(v).toBe(2);
    expect(await withUser(aisha, (tx) => checkReport(tx, welfare, "take", null))).toBe(2); // a second tap changes nothing
    expect(await row(welfare)).toMatchObject({ status: "reviewing", version: 2 });
    const mineNow = (await withUser(g1, (tx) => getReport(tx, welfare)))!;
    expect(mineNow.check).toMatchObject({ state: "taken", byMe: false, byName: null });
    expect(mineNow.updates_list.map((u) => u.body)).toEqual(["A caretaker has read your report and is going to check on Ginger."]);
    expect(JSON.stringify(mineNow)).not.toContain("Aisha");
    // other caretakers see who has it
    const forMei = (await withUser(mei, (tx) => guestReportsToAnswer(tx))).find((r) => r.id === welfare)!;
    expect(forMei.check).toMatchObject({ state: "taken", byMe: false, byName: "Aisha" });
    await expectCode(withUser(mei, (tx) => checkReport(tx, welfare, "take", null)), "conflict");
    await expectCode(withUser(mei, (tx) => checkReport(tx, welfare, "done", "seen_ok")), "conflict");
  });

  it("the caretaker can give it back, a moderator can free it, and someone else can then take it", async () => {
    await withUser(aisha, (tx) => checkReport(tx, welfare, "release", null));
    expect(await row(welfare)).toMatchObject({ check_by: null, check_taken_at: null, status: "reviewing" });
    await expectCode(withUser(aisha, (tx) => checkReport(tx, welfare, "release", null)), "conflict");
    await withUser(mei, (tx) => checkReport(tx, welfare, "take", null));
    await expectCode(withUser(aisha, (tx) => checkReport(tx, welfare, "release", null)), "forbidden");
    await withUser(devi, (tx) => checkReport(tx, welfare, "release", null)); // a moderator frees it
    await withUser(aisha, (tx) => checkReport(tx, welfare, "take", null));
    expect((await updates(g1, welfare)).filter((u) => u.startsWith("The caretaker who was going to check could not go"))).toHaveLength(2);
  });

  it("recording what was found needs one of three outcomes, happens once, and tells the guest in a fixed sentence", async () => {
    await expectCode(withUser(aisha, (tx) => checkReport(tx, welfare, "done", null)), "invalid");
    await expectCode(withUser(aisha, (tx) => tx.exec("select api.report_check($1, 'done', 'made_up')", [welfare])), "invalid");
    await withUser(aisha, (tx) => checkReport(tx, welfare, "done", "needs_care"));
    expect(await row(welfare)).toMatchObject({ check_outcome: "needs_care", status: "reviewing" });
    const r = (await withUser(g1, (tx) => getReport(tx, welfare)))!;
    expect(r.check).toMatchObject({ state: "done", outcome: "needs_care", byName: null });
    expect(r.updates_list.at(-1)!.body).toBe("A caretaker checked on Ginger and agrees that care is needed. The caretakers here are following up. Thank you for telling us.");
    await expectCode(withUser(aisha, (tx) => checkReport(tx, welfare, "done", "seen_ok")), "conflict");
    await expectCode(withUser(mei, (tx) => checkReport(tx, welfare, "take", null)), "conflict");
    // closing stays a moderator's decision, and the guest sees it
    const version = (await row(welfare)).version as number;
    await expectCode(withUser(aisha, (tx) => transitionReport(tx, welfare, "closed", "done here", version, false)), "forbidden");
    await withUser(mei, (tx) => transitionReport(tx, welfare, "closed", "A caretaker is following up with care", version, false));
    expect((await withUser(g1, (tx) => getReport(tx, welfare)))!.status).toBe("closed");
  });

  it("a possible-abuse report and an account holder's report cannot be taken by anyone", async () => {
    for (const token of [aisha, mei, devi]) await expectCode(withUser(token, (tx) => checkReport(tx, abuse, "take", null)), "not_found");
    const members = (await admin().query("select id from public.reports where not from_guest and neighbourhood_id = $1 limit 1", [nid])).rows[0].id as string;
    await expectCode(withUser(mei, (tx) => checkReport(tx, members, "take", null)), "not_found");
    expect((await admin().query("select count(*)::int as n from public.reports where not from_guest and (check_by is not null or check_outcome is not null)")).rows[0].n).toBe(0);
  });

  it("a report with no cat named is answered in words that name no cat, and a closed one cannot be answered", async () => {
    const g3 = (await guestSignIn()).token;
    const hazard = (await send(g3, { type: "hazard", catId: null, original: "There is broken glass on the grass by the fitness corner.", reviewed: "" })).id;
    await withUser(aisha, (tx) => checkReport(tx, hazard, "done", "seen_ok")); // found without taking first
    expect(await updates(g3, hazard)).toEqual(["A caretaker checked and did not find a problem. Thank you for telling us."]);
    const other = (await send(g3, { original: "The same cat was not at its usual spot tonight." })).id;
    const v = (await row(other)).version as number;
    await withUser(mei, (tx) => transitionReport(tx, other, "reviewing", "Reading it now", v, false));
    await withUser(mei, (tx) => transitionReport(tx, other, "closed", "Duplicate of an earlier report", v + 1, false));
    await expectCode(withUser(aisha, (tx) => checkReport(tx, other, "take", null)), "invalid");
  });
});

describe("limits, lifetime and what stays untouched", () => {
  it("one guest can send three reports in an hour and no more", async () => {
    const g = (await guestSignIn()).token;
    for (let i = 0; i < 3; i++) await send(g, { original: `Observation number ${i + 1} about the grey cat.` });
    await expectCode(send(g), "rate_limited");
    expect((await withUser(g, (tx) => myReports(tx))).length).toBe(3);
  });

  it("all guests together are capped for the day, without affecting account holders", async () => {
    await admin().query(
      `insert into public.reports (neighbourhood_id, reporter_id, from_guest, type, original_observation, reviewed_description, client_request_id)
       select $1, null, true, 'other', 'Filler for the cap test.', 'Filler for the cap test.', gen_random_uuid() from generate_series(1, 60)`, [nid]);
    const g = (await guestSignIn()).token;
    await expectCode(send(g), "rate_limited");
    await expect(send(ben, { catId: cats.kopi })).resolves.toMatchObject({ created: true });
    await admin().query("delete from public.reports where original_observation = 'Filler for the cap test.'");
  });

  it("a report outlives the guest who sent it", async () => {
    const g = (await guestSignIn()).token;
    const id = (await send(g, { original: "The tabby was sneezing a lot near the shelter this evening." })).id;
    const uid = (await withUser(g, (tx) => tx.one<{ id: string }>("select app.uid() as id")))!.id;
    await admin().query("update auth.guests set expires_at = now() - interval '1 minute' where user_id = $1", [uid]);
    await admin().query("select * from auth.purge_expired()");
    expect((await admin().query("select count(*)::int as n from auth.users where id = $1", [uid])).rows[0].n).toBe(0);
    expect(await row(id)).toMatchObject({ from_guest: true, reporter_id: null, status: "new" });
    const list = await withUser(aisha, (tx) => guestReportsToAnswer(tx));
    expect(list.find((r) => r.id === id)).toMatchObject({ mine: false, check: { state: "open" } });
    await withUser(aisha, (tx) => checkReport(tx, id, "done", "not_found"));
    expect((await withUser(mei, (tx) => getReport(tx, id)))!.history[0]).toMatchObject({ from: null, to: "new" });
  });

  it("a report and its answer never touch the map, the shared revision or anyone's collection", async () => {
    const before = {
      rev: await withUser(aisha, (tx) => revision(tx)),
      home: JSON.stringify((await withUser(aisha, (tx) => loadHome(tx, new Date("2030-01-01T00:00:00Z"), CFG, { neighbourhood: "Yishun", isDemo: true, isGuest: false }))).cats),
      stamps: (await admin().query("select count(*)::int as n from public.fieldbook_stamps")).rows[0].n,
      cards: (await admin().query("select count(*)::int as n from public.guest_cards")).rows[0].n,
      follow: (await admin().query("select count(*)::int as n from public.follow_ups")).rows[0].n,
    };
    const g = (await guestSignIn()).token;
    const id = (await send(g, { urgency: "urgent", catId: cats.oreo, original: "The black and white cat looked very thin today." })).id;
    await withUser(aisha, (tx) => checkReport(tx, id, "take", null));
    await withUser(aisha, (tx) => checkReport(tx, id, "done", "needs_care"));
    const after = {
      rev: await withUser(aisha, (tx) => revision(tx)),
      home: JSON.stringify((await withUser(aisha, (tx) => loadHome(tx, new Date("2030-01-01T00:00:00Z"), CFG, { neighbourhood: "Yishun", isDemo: true, isGuest: false }))).cats),
      stamps: (await admin().query("select count(*)::int as n from public.fieldbook_stamps")).rows[0].n,
      cards: (await admin().query("select count(*)::int as n from public.guest_cards")).rows[0].n,
      follow: (await admin().query("select count(*)::int as n from public.follow_ups")).rows[0].n,
    };
    expect(after).toEqual(before);
  });
});
