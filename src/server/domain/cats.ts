import { AppError } from "@/lib/errors";
import type { CatDetail, CatSnapshot, Sterilised } from "@/lib/types";
import type { Tx } from "../db";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

type SnapRow = {
  id: string; name: string; aliases: string[]; coat: string | null; markings: string | null; zone_id: string | null;
  zone_name: string | null; sterilised: Sterilised; portrait_photo_id: string | null; version: number;
  last_fed_at: Date | null; last_water_at: Date | null; last_groomed_at: Date | null; last_haircut_at: Date | null;
  last_seen_at: Date | null; last_vet_at: Date | null; open_follow_ups: number; last_fed_by: string | null;
  age_estimate_years: number | null; age_as_of: Date | string | null; personality_facts: string[]; bio: string | null;
  bio_fact_refs: string[] | null; created_by: string; state: "active" | "merged";
  seen_zone_id: string | null; seen_zone_name: string | null; seen_zone_slug: string | null; seen_zone_at: Date | null;
  seen_zone_hidden: boolean | null; seen_zone_has_centre: boolean | null; map_hidden: boolean; portrait_focal: { card?: { x: number; y: number } } | null;
};

// "Last" values come from the maximum valid occurred_at — never from insertion order.
// Voided and future-dated events are excluded. Food left without a sighting does not count as seen.
const SNAPSHOT_SQL = `
  select c.id, c.name, c.aliases, c.coat, c.markings, c.zone_id, z.name as zone_name, c.sterilised,
         -- the chosen portrait, or (if it was removed or is held for review) the newest photo still shared for this cat
         coalesce(c.portrait_photo_id, (select p.id from public.photos p where p.cat_id = c.id and p.visibility = 'neighbourhood'
                                          order by p.created_at desc limit 1)) as portrait_photo_id,
         c.version, c.age_estimate_years, c.age_as_of, c.personality_facts, c.bio,
         c.bio_fact_refs, c.created_by, c.state,
         l.last_fed_at, l.last_water_at, l.last_groomed_at, l.last_haircut_at, l.last_seen_at, l.last_vet_at,
         coalesce(f.n, 0)::int as open_follow_ups, lf.last_fed_by, c.map_hidden,
         ls.zone_id as seen_zone_id, sz.name as seen_zone_name, sz.slug as seen_zone_slug, ls.occurred_at as seen_zone_at,
         sz.map_hidden as seen_zone_hidden, (sz.map_lon is not null) as seen_zone_has_centre,
         (select p.focal from public.photos p where p.id = c.portrait_photo_id) as portrait_focal
    from public.cats c
    left join public.zones z on z.id = c.zone_id
    left join lateral (
      select max(cl.occurred_at) filter (where cl.event_type = 'fed') as last_fed_at,
             max(cl.occurred_at) filter (where cl.event_type = 'water') as last_water_at,
             max(cl.occurred_at) filter (where cl.event_type = 'groomed') as last_groomed_at,
             max(cl.occurred_at) filter (where cl.event_type = 'groomed' and cl.detail = 'haircut') as last_haircut_at,
             max(cl.occurred_at) filter (where cl.event_type = 'seen' or cl.directly_seen) as last_seen_at,
             max(cl.occurred_at) filter (where cl.event_type = 'vet') as last_vet_at
        from public.care_logs cl
       where cl.cat_id = c.id and cl.voided_at is null and cl.occurred_at <= $1
    ) l on true
    left join lateral (
      select p.display_name as last_fed_by
        from public.care_logs cl left join public.profiles p on p.user_id = cl.author_id
       where cl.cat_id = c.id and cl.event_type = 'fed' and cl.voided_at is null and cl.occurred_at <= $1
       order by cl.occurred_at desc limit 1
    ) lf on true
    left join lateral (
      select count(*) as n from public.follow_ups fu where fu.cat_id = c.id and fu.state <> 'resolved'
    ) f on true
    -- Where the cat was last seen: the latest valid, directly confirmed observation that carries a broad area.
    -- Ordered by event time; ties fall to the later record, then the id, so the answer never flickers.
    -- Food left without a sighting has no area and can never move a cat on the map.
    left join lateral (
      select cl.zone_id, cl.occurred_at
        from public.care_logs cl
       where cl.cat_id = c.id and cl.voided_at is null and cl.occurred_at <= $1
         and (cl.event_type = 'seen' or cl.directly_seen) and cl.zone_id is not null
       order by cl.occurred_at desc, cl.recorded_at desc, cl.id desc
       limit 1
    ) ls on true
    left join public.zones sz on sz.id = ls.zone_id`;

function toSnapshot(r: SnapRow): CatSnapshot {
  return {
    id: r.id, name: r.name, aliases: r.aliases, coat: r.coat, markings: r.markings, zoneId: r.zone_id, zoneName: r.zone_name,
    sterilised: r.sterilised, portraitPhotoId: r.portrait_photo_id, version: r.version,
    lastFedAt: iso(r.last_fed_at), lastWaterAt: iso(r.last_water_at), lastGroomedAt: iso(r.last_groomed_at),
    lastHaircutAt: iso(r.last_haircut_at), lastSeenAt: iso(r.last_seen_at), lastVetAt: iso(r.last_vet_at),
    openFollowUps: r.open_follow_ups, lastFedBy: r.last_fed_by,
    seenZoneId: r.seen_zone_id, seenZoneName: r.seen_zone_name, seenZoneSlug: r.seen_zone_slug, seenZoneAt: iso(r.seen_zone_at),
    onMap: !!r.seen_zone_id && !!r.seen_zone_has_centre && !r.seen_zone_hidden && !r.map_hidden,
    mapHidden: r.map_hidden,
    portraitFocus: r.portrait_focal?.card ?? null,
  };
}

export async function listCats(tx: Tx, now: Date, search?: string): Promise<CatSnapshot[]> {
  const q = search?.trim();
  const rows = q
    ? await tx.rows<SnapRow>(
        `${SNAPSHOT_SQL}
          where c.state = 'active'
            and (c.name ilike $2 or c.coat ilike $2 or c.markings ilike $2
                 or exists (select 1 from unnest(c.aliases) a where a ilike $2))
          order by lower(c.name), c.created_at`,
        [now, `%${q.replace(/[%_\\]/g, "\\$&")}%`],
      )
    : await tx.rows<SnapRow>(`${SNAPSHOT_SQL} where c.state = 'active' order by lower(c.name), c.created_at`, [now]);
  return rows.map(toSnapshot);
}

export async function getCat(tx: Tx, id: string, now: Date): Promise<CatDetail | null> {
  const r = await tx.one<SnapRow>(`${SNAPSHOT_SQL} where c.id = $2`, [now, id]);
  if (!r) return null;
  const asOf = r.age_as_of instanceof Date ? r.age_as_of.toISOString().slice(0, 10) : r.age_as_of;
  return {
    ...toSnapshot(r), ageEstimateYears: r.age_estimate_years, ageAsOf: asOf, personalityFacts: r.personality_facts,
    bio: r.bio, bioFactRefs: r.bio_fact_refs, createdBy: r.created_by, state: r.state,
  };
}

export interface CatInput {
  name: string;
  aliases: string[];
  zoneId: string | null;
  coat: string | null;
  markings: string | null;
  ageEstimateYears: number | null;
  sterilised: Sterilised;
  personalityFacts: string[];
}

export async function createCat(tx: Tx, input: CatInput): Promise<string> {
  const row = await tx.one<{ id: string }>(
    `insert into public.cats (neighbourhood_id, created_by, name, aliases, zone_id, coat, markings, age_estimate_years, age_as_of,
                              sterilised, personality_facts)
     values (app.nid(), app.uid(), $1, $2, $3, $4, $5, $6, case when $6::numeric is null then null else current_date end, $7, $8)
     returning id`,
    [input.name, input.aliases, input.zoneId, input.coat, input.markings, input.ageEstimateYears, input.sterilised, input.personalityFacts],
  );
  return row!.id;
}

export async function updateCat(tx: Tx, id: string, input: CatInput, expectedVersion: number): Promise<void> {
  const n = await tx.exec(
    `update public.cats
        set name = $3, aliases = $4, zone_id = $5, coat = $6, markings = $7,
            age_as_of = case when $8::numeric is null then null
                             when age_estimate_years is distinct from $8::numeric then current_date else age_as_of end,
            age_estimate_years = $8, sterilised = $9, personality_facts = $10
      where id = $1 and version = $2`,
    [id, expectedVersion, input.name, input.aliases, input.zoneId, input.coat, input.markings, input.ageEstimateYears, input.sterilised, input.personalityFacts],
  );
  if (n === 0) await explainNoUpdate(tx, id);
}

async function explainNoUpdate(tx: Tx, id: string): Promise<never> {
  const cat = await tx.one<{ created_by: string; me: string; mod: boolean }>(
    "select created_by, app.uid() as me, app.is_mod() as mod from public.cats where id = $1",
    [id],
  );
  if (!cat) throw new AppError("not_found", "That cat isn't in your neighbourhood.");
  if (cat.created_by !== cat.me && !cat.mod) throw new AppError("forbidden", "Only the person who added this cat, or a moderator, can edit the profile.");
  throw new AppError("conflict", "Someone else edited this profile while you were working. Reload to see their changes — your text is still here.");
}

export async function approveBio(tx: Tx, id: string, bio: string | null, factRefs: string[] | null, expectedVersion: number): Promise<void> {
  const n = await tx.exec("update public.cats set bio = $3, bio_fact_refs = $4 where id = $1 and version = $2", [
    id, expectedVersion, bio, factRefs ? JSON.stringify(factRefs) : null,
  ]);
  if (n === 0) await explainNoUpdate(tx, id);
}

export async function setPortrait(tx: Tx, catId: string, photoId: string | null): Promise<void> {
  const n = await tx.exec("update public.cats set portrait_photo_id = $2 where id = $1", [catId, photoId]);
  if (n === 0) await explainNoUpdate(tx, catId);
}

export async function listZones(tx: Tx): Promise<{ id: string; name: string }[]> {
  return tx.rows("select id, name from public.zones order by sort, name");
}

export interface MapZone { id: string; slug: string | null; name: string; lon: number; lat: number }
/** Zones that may be drawn: those with a predetermined centre that a moderator has not hidden. */
export async function listMapZones(tx: Tx): Promise<MapZone[]> {
  return tx.rows<MapZone>(
    "select id, slug, name, map_lon as lon, map_lat as lat from public.zones where map_lon is not null and not map_hidden order by sort, name",
  );
}

/** Exact location. RLS returns nothing unless the caller is a verified active caretaker here. */
export async function getCatLocation(tx: Tx, catId: string): Promise<{ description: string; updatedAt: string; updatedByName: string } | null> {
  const r = await tx.one<{ description: string; updated_at: Date; name: string | null }>(
    `select l.description, l.updated_at, p.display_name as name
       from public.cat_locations l left join public.profiles p on p.user_id = l.updated_by
      where l.cat_id = $1`,
    [catId],
  );
  return r ? { description: r.description, updatedAt: r.updated_at.toISOString(), updatedByName: r.name ?? "A caretaker" } : null;
}

export async function setCatLocation(tx: Tx, catId: string, description: string): Promise<void> {
  const ok = await tx.one<{ v: boolean }>("select app.is_verified() as v");
  if (!ok?.v) throw new AppError("forbidden", "Only verified caretakers can see or change a cat's exact spot.");
  const updated = await tx.exec(
    "update public.cat_locations set description = $2, updated_by = app.uid(), updated_at = now() where cat_id = $1",
    [catId, description],
  );
  if (updated === 0) {
    await tx.exec("insert into public.cat_locations (cat_id, neighbourhood_id, description, updated_by) values ($1, app.nid(), $2, app.uid())", [catId, description]);
  }
}
