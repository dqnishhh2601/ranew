// Recognition scope and the portrait crop, as the database enforces them. Vectors here are made up on purpose:
// this file is about WHO can match against WHAT, not about how good the encoder is (that is eval/reid).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoSignIn, guestSignIn } from "@/server/auth";
import { closePools, withUser } from "@/server/db";
import { seedDemo } from "../../scripts/lib/seed-demo";
import { admin, closeAdmin, uuid } from "../helpers";

const MODEL = "test-encoder@1";
const DIMS = 16;
const unit = (i: number) => Array.from({ length: DIMS }, (_, k) => (k === i ? 1 : 0));
const mix = (i: number, j: number, a: number) => { const v = unit(i).map((x, k) => x * a + unit(j)[k] * Math.sqrt(1 - a * a)); return v; };

let cats: Record<string, string>;
let users: Record<string, string>;
let nid: string, otherNid: string;
let aisha: string, ben: string, mei: string, omar: string, guest: string;
const photo: Record<string, string> = {};

async function addReference(key: string, catId: string, neighbourhood: string, owner: string, vector: number[], model = MODEL) {
  const id = uuid();
  await admin().query(
    `insert into public.photos (id, neighbourhood_id, owner_id, cat_id, purpose, visibility, is_reference, object_key, thumb_key, width, height, bytes, reviewed_by_owner)
     values ($1, $2, $3, $4, 'gallery', 'neighbourhood', true, $5, $6, 800, 600, 1000, true)`,
    [id, neighbourhood, owner, catId, `p/${id}`, `t/${id}`]);
  await admin().query("insert into public.photo_embeddings (photo_id, neighbourhood_id, model_version, dims, embedding, state) values ($1, $2, $3, $4, $5, 'ready')",
    [id, neighbourhood, model, vector.length, vector]);
  photo[key] = id;
}
const match = (token: string, vector: number[], model = MODEL) =>
  withUser(token, (tx) => tx.rows<{ cat_id: string; photo_id: string; similarity: number }>("select * from api.match_refs($1, $2)", [vector, model]));

beforeAll(async () => {
  const seeded = await seedDemo(process.env.RANEW_TEST_DB ?? "ranew_test", { withPhotos: false, feedCheckHour: 0 });
  ({ cats, users } = seeded);
  nid = seeded.neighbourhoodId;
  otherNid = seeded.otherNeighbourhoodId;
  aisha = (await demoSignIn("aisha")).token;
  ben = (await demoSignIn("ben")).token;
  mei = (await demoSignIn("mei")).token;
  omar = (await demoSignIn("omar")).token;
  guest = (await guestSignIn()).token;
});
afterAll(async () => {
  await closePools();
  await closeAdmin();
});

describe("matching is scoped before anything is ranked", () => {
  it("an empty index returns nothing rather than failing", async () => {
    expect(await match(aisha, unit(0))).toEqual([]);
  });

  it("returns only this neighbourhood's approved references, with a similarity and never a vector", async () => {
    await addReference("mochi", cats.mochi, nid, users.aisha, unit(0));
    await addReference("kaya", cats.kaya, nid, users.aisha, unit(1));
    await addReference("milo", cats.milo, otherNid, users.omar, unit(0)); // identical vector, other neighbourhood
    const rows = await match(aisha, mix(0, 1, 0.9));
    expect(rows.map((r) => r.photo_id).sort()).toEqual([photo.mochi, photo.kaya].sort());
    expect(Object.keys(rows[0]).sort()).toEqual(["cat_id", "photo_id", "similarity"]);
    const byPhoto = new Map(rows.map((r) => [r.photo_id, Number(r.similarity)]));
    expect(byPhoto.get(photo.mochi)).toBeCloseTo(0.9, 5);
    expect(byPhoto.get(photo.kaya)).toBeCloseTo(Math.sqrt(1 - 0.81), 5);
  });

  it("the other neighbourhood sees its own reference and none of Yishun's, for the very same query", async () => {
    const rows = await match(omar, unit(0));
    expect(rows.map((r) => r.photo_id)).toEqual([photo.milo]);
  });

  it("never mixes encoder versions or vector sizes", async () => {
    expect(await match(aisha, unit(0), "another-encoder@2")).toEqual([]);
    expect(await match(aisha, [...unit(0), 0, 0])).toEqual([]);
    await addReference("mochi-old", cats.mochi, nid, users.aisha, unit(0), "old-encoder@0");
    expect((await match(aisha, unit(0))).map((r) => r.photo_id)).not.toContain(photo["mochi-old"]);
  });

  it("a held, removed or no-longer-reference photo stops matching at once", async () => {
    let i = 0;
    for (const change of ["visibility = 'held'", "visibility = 'removed', removed_at = now()", "is_reference = false"]) {
      const key = `temp-${i++}`;
      await addReference(key, cats.pepper, nid, users.aisha, unit(5));
      expect((await match(aisha, unit(5))).map((r) => r.photo_id), `before: ${change}`).toContain(photo[key]);
      await admin().query(`update public.photos set ${change} where id = $1`, [photo[key]]);
      expect((await match(aisha, unit(5))).map((r) => r.photo_id), change).not.toContain(photo[key]);
    }
    // and a removed photo cannot be quietly put back into the reference set
    await expect(admin().query("update public.photos set visibility = 'neighbourhood' where id = $1", [photo["temp-1"]])).rejects.toThrow(/removed/);
  });

  it("the reference set really drives the result: remove the only reference and the cat is no longer offered", async () => {
    const before = await match(aisha, unit(0));
    expect(before.map((r) => r.cat_id)).toContain(cats.mochi);
    await admin().query("update public.photos set is_reference = false where id = $1", [photo.mochi]);
    const after = await match(aisha, unit(0));
    expect(after.map((r) => r.cat_id)).not.toContain(cats.mochi);
    await admin().query("update public.photos set is_reference = true where id = $1", [photo.mochi]);
  });

  it("at most three references per cat take part, oldest first, and a withdrawn one makes room for the next", async () => {
    // five references of one cat, each pointing a different way, with known ages
    for (let i = 0; i < 5; i++) {
      await addReference(`g${i}`, cats.ginger, nid, users.aisha, unit(8 + i));
      await admin().query("update public.photos set created_at = now() - make_interval(days => $2) where id = $1", [photo[`g${i}`], 10 - i]);
    }
    const ofGinger = async () => (await match(aisha, unit(8))).filter((r) => r.cat_id === cats.ginger).map((r) => r.photo_id).sort();
    expect(await ofGinger()).toEqual([photo.g0, photo.g1, photo.g2].sort());
    // a query that is identical to the fourth reference still cannot reach it: it is not in the compared set
    const fourth = (await match(aisha, unit(11))).filter((r) => r.cat_id === cats.ginger);
    expect(fourth).toHaveLength(3);
    expect(Math.max(...fourth.map((r) => Number(r.similarity)))).toBeCloseTo(0, 5);
    // hold one of the three: the next oldest takes its place at once
    await admin().query("update public.photos set visibility = 'held' where id = $1", [photo.g1]);
    expect(await ofGinger()).toEqual([photo.g0, photo.g2, photo.g3].sort());
    // other cats are unaffected by one cat's count
    expect((await match(aisha, unit(0))).map((r) => r.cat_id)).toContain(cats.mochi);
  });

  it("a guest may match against the fictional demo references only, and can store nothing", async () => {
    const rows = await match(guest, unit(0));
    expect(rows.map((r) => r.photo_id)).toContain(photo.mochi);
    expect(rows.map((r) => r.photo_id)).not.toContain(photo.milo);
    await expect(withUser(guest, (tx) => tx.exec("select api.store_embedding($1, $2, $3)", [photo.mochi, MODEL, unit(3)]))).rejects.toThrow();
    const still = await admin().query("select embedding[1] as first from public.photo_embeddings where photo_id = $1", [photo.mochi]);
    expect(Number(still.rows[0].first)).toBe(1);
  });

  it("nobody can read the stored vectors directly", async () => {
    for (const token of [aisha, mei, guest]) {
      const rows = await withUser(token, (tx) => tx.rows("select embedding from public.photo_embeddings")).catch(() => []);
      expect(rows).toEqual([]);
    }
  });
});

describe("portrait crop", () => {
  const focal = (x: number, y: number, size: number) => JSON.stringify({ avatar: { x, y, size }, card: { x, y } });
  const stored = async (id: string) => (await admin().query("select focal from public.photos where id = $1", [id])).rows[0].focal;

  it("the photo's owner and a moderator may set it; it comes back with the storage keys to re-cut", async () => {
    const keys = await withUser(aisha, (tx) => tx.one<{ object_key: string; thumb_key: string }>("select * from api.set_photo_focal($1, $2::jsonb)", [photo.mochi, focal(0.3, 0.4, 0.5)]));
    expect(keys).toEqual({ object_key: `p/${photo.mochi}`, thumb_key: `t/${photo.mochi}` });
    expect((await stored(photo.mochi)).avatar).toEqual({ x: 0.3, y: 0.4, size: 0.5 });
    await withUser(mei, (tx) => tx.exec("select api.set_photo_focal($1, $2::jsonb)", [photo.mochi, focal(0.6, 0.6, 0.7)]));
    expect((await stored(photo.mochi)).avatar.x).toBe(0.6);
  });

  it("another member, a guest and another neighbourhood's moderator are refused, and nothing changes", async () => {
    for (const token of [ben, guest, omar]) {
      await expect(withUser(token, (tx) => tx.exec("select api.set_photo_focal($1, $2::jsonb)", [photo.mochi, focal(0.1, 0.1, 0.2)]))).rejects.toThrow();
    }
    expect((await stored(photo.mochi)).avatar.x).toBe(0.6);
  });

  it("a crop outside the photo, or not shaped like a crop, is refused by the database itself", async () => {
    for (const bad of [focal(1.5, 0.5, 0.5), focal(0.5, 0.5, 0), JSON.stringify({ avatar: "centre" }), JSON.stringify([1, 2, 3])]) {
      await expect(withUser(aisha, (tx) => tx.exec("select api.set_photo_focal($1, $2::jsonb)", [photo.mochi, bad])), bad).rejects.toThrow();
    }
    expect((await stored(photo.mochi)).avatar.x).toBe(0.6);
  });
});
