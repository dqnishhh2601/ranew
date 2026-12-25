// Seeds the clearly-labelled fictional demo: two isolated neighbourhoods, six demo cats with relative
// histories, demo personas for every permission role, and (when assets are present) licensed photos.
// Runs as the table owner through the admin connection. Demo data only — it refuses to touch anything else.
import { seedFieldbook } from "./seed-fieldbook";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { hashPassword } from "../../src/server/auth";
import { parseFocal, sanitiseImage, type Focal } from "../../src/server/images";
import { deleteObject, newKey, putObject } from "../../src/server/storage";
import { startOfLocalDay } from "../../src/lib/time";
import { ROOT } from "./env";
import { adminClient } from "./dbadmin";

export const DEMO_TZ = "Asia/Singapore";
export const DEMO_INVITE = "YISHUN-DEMO";
/** Stable identifier of the fictional Yishun dataset; guest sessions can only ever read this one. */
export const DEMO_SLUG = "demo-yishun";
export const OTHER_INVITE = "RIVER-DEMO";

type Embedder = (jpeg: Buffer) => Promise<{ model: string; vector: number[] } | null>;

export interface SeedOptions {
  now?: Date;
  withPhotos?: boolean;
  embed?: Embedder | null;
  /** Local hour after which a missing feed record becomes a prompt. Tests pass 0 so the story does not depend on the time of day. */
  feedCheckHour?: number;
  log?: (m: string) => void;
}

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest();

async function wipeDemo(c: pg.Client): Promise<string[]> {
  const nids = (await c.query("select id from public.neighbourhoods where is_demo")).rows.map((r) => r.id as string);
  const keys: string[] = [];
  if (nids.length) {
    const k = await c.query(
      `select object_key as k from public.photos where neighbourhood_id = any($1)
       union all select thumb_key from public.photos where neighbourhood_id = any($1)
       union all select medium_key from public.photos where neighbourhood_id = any($1) and medium_key is not null
       union all select object_key from public.report_evidence where neighbourhood_id = any($1)`,
      [nids],
    );
    keys.push(...k.rows.map((r) => r.k as string));
    await c.query("update public.cats set portrait_photo_id = null, merged_into_id = null, state = 'active' where neighbourhood_id = any($1)", [nids]).catch(async () => {
      await c.query("update public.cats set portrait_photo_id = null where neighbourhood_id = any($1)", [nids]);
    });
    for (const t of ["cat_merges", "report_evidence", "reports", "photo_flags", "photos", "follow_ups", "care_log_revisions", "care_logs", "cat_locations"]) {
      if (t === "care_log_revisions") {
        await c.query("delete from public.care_log_revisions where neighbourhood_id = any($1)", [nids]);
      } else {
        await c.query(`delete from public.${t} where neighbourhood_id = any($1)`, [nids]);
      }
    }
    await c.query("delete from public.cats where neighbourhood_id = any($1)", [nids]);
    await c.query("delete from public.audit_events where neighbourhood_id = any($1)", [nids]);
    await c.query("delete from public.neighbourhoods where id = any($1)", [nids]);
  }
  await c.query("delete from auth.users where is_demo");
  await c.query("delete from app.rate_events");
  return keys;
}

export const DEMO_ZONES = [
  { slug: "park", name: "Yishun Park", lon: 103.843, lat: 1.4245 },
  { slug: "central", name: "Yishun Central", lon: 103.835, lat: 1.4294 },
  { slug: "chong-pang", name: "Chong Pang", lon: 103.8285, lat: 1.4345 },
  { slug: "khatib", name: "Khatib", lon: 103.833, lat: 1.4174 },
  { slug: "east", name: "Yishun East", lon: 103.8466, lat: 1.43 },
  { slug: "northland", name: "Northland", lon: 103.838, lat: 1.4381 },
  { slug: "lower-seletar", name: "Lower Seletar", lon: 103.8318, lat: 1.4092 },
] as const;

interface CatSeed {
  key: string; name: string; aliases: string[]; zone: string; coat: string; markings: string; age: number | null;
  sterilised: "yes" | "no" | "unknown"; facts: string[]; bio: string | null; location?: string;
}

const CATS: CatSeed[] = [
  { key: "mochi", name: "Mochi", aliases: ["Mo"], zone: "park", coat: "Cream with dark points", markings: "Dark ears and tail, pale blue eyes",
    age: 3, sterilised: "yes", facts: ["Waits by the benches", "Greets people with a slow blink"], bio: null, location: "Under the second bench past the park gate" },
  { key: "oreo", name: "Oreo", aliases: ["Fluff"], zone: "khatib", coat: "Black and white, long-haired", markings: "Dark mask over both eyes, white muzzle and chest",
    age: 6, sterilised: "yes", facts: ["Sits and watches from the shade", "Keeps a polite distance"], bio: "Oreo is a long-haired black-and-white cat with a dark mask who prefers to sit and watch from the shade.", location: "Shaded kerb beside the motorcycle bays" },
  { key: "kopi", name: "Kopi", aliases: [], zone: "central", coat: "Brown tabby", markings: "Dark stripes along the back, short tail",
    age: 1.5, sterilised: "no", facts: ["Follows familiar footsteps", "Chirps before meals"], bio: "Kopi is a brown tabby who follows familiar footsteps and chirps when dinner is near." },
  { key: "ginger", name: "Ginger", aliases: ["Uncle G"], zone: "chong-pang", coat: "Orange tabby", markings: "Pale freckles on the forehead, faint rings on the tail",
    age: 8, sterilised: "yes", facts: ["Enjoys brushing", "Naps in the afternoon"], bio: "Ginger is an orange tabby with a freckled forehead, a love of brushing and a standing afternoon nap." },
  { key: "pepper", name: "Pepper", aliases: [], zone: "east", coat: "Grey", markings: "White paws",
    age: 4, sterilised: "yes", facts: ["Likes quiet corners", "Comes out at dusk"], bio: "Pepper is grey with white paws and a fondness for quiet corners." },
  { key: "kaya", name: "Kaya", aliases: ["Kaya Toast"], zone: "park", coat: "Calico", markings: "Orange patch over one eye",
    age: null, sterilised: "unknown", facts: ["Curious about bags", "First to investigate anything new"], bio: "Kaya is a calico who is curious about bags and first to inspect anything new." },
];

export async function seedDemo(database: string, opts: SeedOptions = {}): Promise<{ neighbourhoodId: string; otherNeighbourhoodId: string; cats: Record<string, string>; users: Record<string, string> }> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? new Date();
  const c = await adminClient(database);
  try {
    await c.query("set role ranew_owner");
    await c.query("begin");
    const oldKeys = await wipeDemo(c);

    const one = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows[0];
    const nid = (await one(
      "insert into public.neighbourhoods (name, slug, time_zone, is_demo, feed_check_hour) values ('Yishun', $2, $1, true, $3) returning id",
      [DEMO_TZ, DEMO_SLUG, opts.feedCheckHour ?? 12],
    )).id as string;
    const otherNid = (await one("insert into public.neighbourhoods (name, slug, time_zone, is_demo) values ('Riverside Row', 'demo-riverside', $1, true) returning id", [DEMO_TZ])).id as string;

    // Broad zones with one predetermined centre each (public place names from OpenStreetMap, not anyone's address).
    const zones: Record<string, string> = {};
    for (const [i, z] of DEMO_ZONES.entries()) {
      zones[z.slug] = (await one(
        "insert into public.zones (neighbourhood_id, name, slug, map_lon, map_lat, sort) values ($1, $2, $3, $4, $5, $6) returning id",
        [nid, z.name, z.slug, z.lon, z.lat, i],
      )).id;
    }
    const otherZone = (await one("insert into public.zones (neighbourhood_id, name) values ($1, 'Riverside path') returning id", [otherNid])).id as string;

    // Demo personas sign in through the demo button (a real session); their passwords are random and unknown.
    const users: Record<string, string> = {};
    const people: [string, string, string, "member" | "moderator", string][] = [
      ["aisha", "Aisha", nid, "member", "verified"],
      ["ben", "Ben", nid, "member", "unverified"],
      ["chitra", "Chitra", nid, "member", "unverified"],
      ["devi", "Devi", nid, "moderator", "unverified"],
      ["mei", "Mei", nid, "moderator", "verified"],
      ["omar", "Omar", otherNid, "moderator", "verified"],
    ];
    const unusable = await hashPassword(randomBytes(24).toString("base64url"));
    for (const [key, name, n, role, verification] of people) {
      const id = (await one("insert into auth.users (email, password_hash, is_demo) values ($1, $2, true) returning id", [`${key}@demo.ranew.test`, unusable])).id as string;
      await c.query("insert into public.profiles (user_id, display_name) values ($1, $2)", [id, name]);
      await c.query("insert into public.memberships (user_id, neighbourhood_id, role, verification) values ($1, $2, $3, $4)", [id, n, role, verification]);
      users[key] = id;
    }
    for (const [code, n] of [[DEMO_INVITE, nid], [OTHER_INVITE, otherNid]] as const) {
      await c.query("insert into public.invites (code_hash, neighbourhood_id, label, max_uses, expires_at) values ($1, $2, 'demo invite', 100000, now() + interval '10 years')", [sha(code), n]);
    }

    // ── cats ──
    const cats: Record<string, string> = {};
    for (const cat of CATS) {
      const id = (await one(
        `insert into public.cats (neighbourhood_id, name, aliases, zone_id, coat, markings, age_estimate_years, age_as_of, sterilised,
                                  personality_facts, bio, bio_fact_refs, bio_approved_by, bio_approved_at, created_by, demo_key)
         values ($1,$2,$3,$4,$5,$6,$7, case when $7::numeric is null then null else $12::date end, $8,$9,$10,$11,
                 case when $10::text is null then null else $13::uuid end, case when $10::text is null then null else $12::timestamptz end, $13, $14)
         returning id`,
        [nid, cat.name, cat.aliases, zones[cat.zone], cat.coat, cat.markings, cat.age, cat.sterilised, cat.facts, cat.bio,
         cat.bio ? JSON.stringify(["coat", "markings", "fact:0", "fact:1"]) : null, now, users.aisha, cat.key],
      )).id as string;
      cats[cat.key] = id;
      if (cat.location) {
        await c.query("insert into public.cat_locations (cat_id, neighbourhood_id, description, updated_by) values ($1,$2,$3,$4)", [id, nid, cat.location, users.aisha]);
      }
    }
    const milo = (await one(
      `insert into public.cats (neighbourhood_id, name, zone_id, coat, markings, sterilised, personality_facts, created_by)
       values ($1, 'Milo', $2, 'White', 'One grey ear', 'yes', '{"Sleeps on the river wall"}', $3) returning id`,
      [otherNid, otherZone, users.omar],
    )).id as string;
    cats.milo = milo;

    // ── care history, all relative to `now` ──
    // "Today" entries are clamped to fall after local midnight even when seeding just past midnight.
    const dayStart = startOfLocalDay(now, DEMO_TZ).getTime();
    let todaySlot = 0;
    const today = (minutesAgo: number) => {
      todaySlot++;
      const span = Math.max(1, now.getTime() - dayStart);
      const wanted = now.getTime() - minutesAgo * 60_000;
      return new Date(wanted > dayStart + 30_000 ? wanted : dayStart + Math.min(span - 1000, Math.floor((span * todaySlot) / 40)));
    };
    const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
    const beforeToday = (hours: number) => new Date(Math.min(now.getTime() - hours * 3_600_000, dayStart - 3_600_000));

    type L = [cat: string, who: string, type: string, at: Date, seen: boolean, extra?: { amount?: number; unit?: string; detail?: string; note?: string }];
    const logs: L[] = [
      // Mochi — seen today; the only cat with no feeding logged today
      ["mochi", "aisha", "seen", today(45), true],
      ["mochi", "chitra", "fed", beforeToday(16), true, { amount: 0.5, unit: "can" }],
      ["mochi", "chitra", "water", beforeToday(16), true],
      ["mochi", "aisha", "fed", beforeToday(40), true, { amount: 1, unit: "pouch" }],
      // Oreo — last confirmed sighting four days ago; food left today without seeing Oreo
      ["oreo", "aisha", "seen", ago(24 * 4 + 2), true],
      ["oreo", "aisha", "fed", ago(24 * 4 + 2), true, { amount: 1, unit: "pouch" }],
      ["oreo", "chitra", "fed", today(90), false, { amount: 0.5, unit: "can", note: "Left food at the usual spot, did not see Oreo" }],
      // Kopi — seen and fed; has an open observation follow-up
      ["kopi", "aisha", "seen", today(150), true],
      ["kopi", "aisha", "fed", today(150), true, { amount: 1, unit: "scoop" }],
      ["kopi", "mei", "fed", beforeToday(20), true, { amount: 1, unit: "scoop" }],
      // Ginger — seen, fed and groomed; earlier haircut
      ["ginger", "mei", "seen", today(120), true],
      ["ginger", "mei", "fed", today(120), true, { amount: 0.5, unit: "can" }],
      ["ginger", "mei", "groomed", today(110), true, { detail: "brushed" }],
      ["ginger", "aisha", "groomed", ago(24 * 21), true, { detail: "haircut", note: "Trim for a matted patch" }],
      // Pepper — seen and fed; earlier vet record
      ["pepper", "chitra", "seen", today(200), true],
      ["pepper", "chitra", "fed", today(200), true, { amount: 1, unit: "pouch" }],
      ["pepper", "mei", "vet", ago(24 * 12), true, { detail: "checkup", note: "Routine check, weight steady" }],
      // Kaya — seen and fed; sterilisation unknown
      ["kaya", "aisha", "seen", today(60), true],
      ["kaya", "aisha", "fed", today(60), true, { amount: 0.5, unit: "can" }],
      ["kaya", "chitra", "water", beforeToday(18), true],
    ];
    let firstKopiLog: string | null = null;
    for (const [cat, who, type, at, seen, extra] of logs) {
      const id = (await one(
        `insert into public.care_logs (neighbourhood_id, cat_id, author_id, client_request_id, event_type, detail, amount, unit, note,
                                       occurred_at, recorded_at, directly_seen, source, zone_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10::timestamptz + interval '1 minute',$11,'seed',$12) returning id`,
        [nid, cats[cat], users[who], randomUUID(), type, extra?.detail ?? null, extra?.amount ?? null, extra?.unit ?? null, extra?.note ?? null, at, seen,
         // only a direct sighting carries an area; food left without seeing the cat never does
         seen ? zones[CATS.find((x) => x.key === cat)!.zone] : null],
      )).id as string;
      if (cat === "kopi" && type === "seen") firstKopiLog = id;
    }
    await c.query(
      `insert into public.care_logs (neighbourhood_id, cat_id, author_id, client_request_id, event_type, occurred_at, recorded_at, directly_seen, source, zone_id)
       values ($1,$2,$3,$4,'seen',$5,$5,true,'seed',$6)`,
      [otherNid, milo, users.omar, randomUUID(), today(30), otherZone],
    );

    await c.query(
      `insert into public.follow_ups (neighbourhood_id, cat_id, category, origin_log_id, note, created_by, created_at)
       values ($1,$2,'eyes_or_skin',$3,'Scratching the left ear more than usual. Worth a closer look.', $4, $5)`,
      [nid, cats.kopi, firstKopiLog, users.aisha, today(140)],
    );

    // One fictional confidential report so the moderator queue is not empty in the demo.
    const reportId = (await one(
      `insert into public.reports (neighbourhood_id, reporter_id, type, original_observation, reviewed_description, zone_id, urgency,
                                   observed_at, client_request_id, submitted_at)
       values ($1,$2,'hazard','there is loose garden netting near the bin area, a cat could get tangled i think',
               'Loose garden netting was seen near the bin area. The reporter thinks a cat could get tangled in it.',
               $3,'normal',$4,$5,$6) returning id`,
      [nid, users.chitra, zones.khatib, ago(5), randomUUID(), ago(4)],
    )).id as string;
    // the "submitted" history entry is written by a trigger at insert time; line it up with the back-dated report
    await c.query("update public.report_status_history set at = $2 where report_id = $1", [reportId, ago(4)]);
    await c.query("insert into public.report_locations (report_id, neighbourhood_id, precise_location) values ($1,$2,'Bin area behind the car park ramp, left of the recycling cage')", [reportId, nid]);

    // One fictional report from a visitor with no account, waiting for a caretaker, so the caretakers' list is not
    // empty in the demo. It has no reporter link: the guest who "sent" it never existed.
    const guestReportId = (await one(
      `insert into public.reports (neighbourhood_id, reporter_id, from_guest, cat_id, type, original_observation, reviewed_description,
                                   zone_id, urgency, observed_at, client_request_id, submitted_at)
       values ($1, null, true, $2, 'welfare', $3, $3, $4, 'normal', $5, $6, $7) returning id`,
      [nid, cats.pepper, "The grey cat with white paws was sneezing a lot this afternoon and walked away from its food.", zones.east, ago(3), randomUUID(), ago(2)],
    )).id as string;
    await c.query("update public.report_status_history set at = $2 where report_id = $1", [guestReportId, ago(2)]);

    // ── photos ──
    // Ginger, Oreo and Kopi use the team's own photographs (one processed master each, see assets/team).
    // The other cats use licensed photo series; their held-out query photos are never seeded, so the
    // demo gallery and the evaluation stay separate. No animal is assigned to two identities.
    let photoCount = 0, embedded = 0;
    const newKeys: string[] = [];
    if (opts.withPhotos !== false) {
      type Src = { key: string; file: string; focal: Focal | null; caption: string | null };
      const sources: Src[] = [];
      const teamPath = path.join(ROOT, "assets", "team", "manifest.json");
      const teamCats = new Set<string>();
      if (existsSync(teamPath)) {
        const team = JSON.parse(readFileSync(teamPath, "utf8")) as { items: { id: string; demo_cat?: string; focal?: unknown }[] };
        for (const it of team.items) {
          const file = path.join(ROOT, "assets", "team", `${it.id}.jpg`);
          if (!it.demo_cat || !existsSync(file)) continue;       // missing master: that cat falls back to its licensed series
          const key = it.demo_cat.toLowerCase();
          teamCats.add(key);
          sources.push({ key, file, focal: parseFocal(it.focal), caption: CAPTIONS[key] ?? null });
        }
      }
      const manifestPath = path.join(ROOT, "assets", "cats", "manifest.json");
      if (existsSync(manifestPath)) {
        type M = { file: string; group: string; demo_name?: string; role?: string };
        const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as M[];
        const rolesPath = path.join(ROOT, "assets", "cats", "roles.json");
        const held = new Set<string>(existsSync(rolesPath) ? (JSON.parse(readFileSync(rolesPath, "utf8")) as { query: string[] }).query : []);
        const focalPath = path.join(ROOT, "assets", "cats", "focal.json");
        const focals = existsSync(focalPath) ? (JSON.parse(readFileSync(focalPath, "utf8")) as Record<string, unknown>) : {};
        const seen: Record<string, number> = {};
        for (const m of manifest) {
          if (m.group !== "known" || !m.demo_name || held.has(m.file) || (m.role ?? "reference") !== "reference") continue;
          const key = m.demo_name.toLowerCase();
          if (teamCats.has(key)) continue;
          const file = path.join(ROOT, "assets", "cats", m.file);
          if (!existsSync(file)) continue;
          seen[key] = (seen[key] ?? 0) + 1;
          sources.push({ key, file, focal: parseFocal(focals[m.file]), caption: seen[key] === 1 ? CAPTIONS[key] ?? null : null });
        }
      }
      const owners = ["aisha", "mei", "chitra"];
      const perCat: Record<string, number> = {};
      for (const src of sources) {
        const key = src.key;
        if (!cats[key]) continue;
        const img = await sanitiseImage(readFileSync(src.file), { focal: src.focal });
        const objectKey = newKey("p"), thumbKey = newKey("t"), mediumKey = newKey("m");
        await putObject(objectKey, img.full);
        await putObject(thumbKey, img.thumb);
        await putObject(mediumKey, img.medium);
        newKeys.push(objectKey, thumbKey, mediumKey);
        const idx = (perCat[key] = (perCat[key] ?? 0) + 1);
        const purpose = idx <= 2 ? "feed" : "gallery";
        const photoId = (await one(
          `insert into public.photos (neighbourhood_id, owner_id, cat_id, purpose, visibility, is_reference, object_key, thumb_key, medium_key, focal,
                                      width, height, bytes, caption, caption_source, reviewed_by_owner, created_at)
           values ($1,$2,$3,$4,'neighbourhood',true,$5,$6,$7,$8,$9,$10,$11,$12,$13,true,$14) returning id`,
          [nid, users[owners[photoCount % owners.length]], cats[key], purpose, objectKey, thumbKey, mediumKey,
           src.focal ? JSON.stringify(src.focal) : null, img.width, img.height, img.full.length,
           src.caption, src.caption ? "manual" : null, new Date(now.getTime() - (photoCount * 7 + 3) * 3_600_000)],
        )).id as string;
        if (idx === 1) await c.query("update public.cats set portrait_photo_id = $2 where id = $1", [cats[key], photoId]);
        photoCount++;
        if (opts.embed) {
          const e = await opts.embed(img.full);
          if (e) {
            await c.query(
              "insert into public.photo_embeddings (photo_id, neighbourhood_id, model_version, dims, embedding, state) values ($1,$2,$3,$4,$5,'ready')",
              [photoId, nid, e.model, e.vector.length, e.vector],
            );
            embedded++;
          }
        }
      }
    }
    await seedFieldbook(c, { nid, users, cats, now });
    await c.query("commit");
    for (const k of oldKeys) await deleteObject(k).catch(() => {});
    log(`seeded demo: 2 neighbourhoods, ${Object.keys(users).length} demo accounts, ${CATS.length + 1} cats, ${logs.length + 1} care logs, ${photoCount} photos (${embedded} embedded)`);
    return { neighbourhoodId: nid, otherNeighbourhoodId: otherNid, cats, users };
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}

const CAPTIONS: Record<string, string> = {
  mochi: "Mochi keeping an eye on the benches",
  oreo: "Oreo, supervising from the shade",
  kopi: "Kopi mid-patrol",
  ginger: "Ginger after a good brushing",
  pepper: "Pepper in a quiet corner",
  kaya: "Kaya inspecting something new",
};
