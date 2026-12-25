// Everything the map-first Home needs in one transaction. The same snapshot query and status engine that
// Cats and profiles use, so counts and "Needs help" never disagree between screens.
import type { HomeActivity, HomeCat, HomeData, HomeZone } from "@/lib/home";
import { project } from "@/lib/map/projection";
import { attentionRank, headline, type StatusConfig } from "@/lib/status";
import { formatSince, formatWhen, toLocalInput } from "@/lib/time";
import { EVENT_LABEL } from "@/lib/types";
import type { Tx } from "../db";
import { listCats, listMapZones, listZones } from "./cats";
import { features } from "../features";
import { yishunTogether } from "./fieldbook";
import { albumOrder, loadAlbum } from "./collection";
import { openFollowUps } from "./followups";
import { recentActivity } from "./logs";
import { withStatus, type CatWithStatus } from "./today";

function toHomeCat(c: CatWithStatus, now: Date, cfg: StatusConfig, note: string | null, claim: string | null, drawable: Set<string>): HomeCat {
  const s = c.status;
  const first = s.reasons[0] ?? null;
  const onMap = c.onMap && !!c.seenZoneId && drawable.has(c.seenZoneId);
  const reasonDetail =
    first === "follow_up_open" ? (note ? `Check requested: ${note}` : "Check requested")
    : first === "not_seen" ? (s.daysSinceSeen === null ? "No sighting yet" : `No confirmed sighting in the last ${cfg.notSeenHours} hours`)
    : first === "no_feed_today" ? "No feed logged today"
    : s.notes[0] === "no_feed_today" ? "No feed logged today" : null;
  return {
    id: c.id, name: c.name, photoId: c.portraitPhotoId,
    zoneId: onMap ? c.seenZoneId : null,
    zoneName: c.mapHidden ? null : c.seenZoneName,
    onMap,
    areaNote: onMap ? null : c.mapHidden || (c.seenZoneId && !drawable.has(c.seenZoneId)) ? "Area hidden" : "Area unknown",
    needsHelp: s.needsHelp,
    reason: headline(s, cfg.notSeenHours),
    reasonDetail,
    suggest: first === "not_seen" ? "sighting" : "feed",
    seen: c.lastSeenAt ? { text: `Last seen ${formatSince(new Date(c.lastSeenAt), now, cfg.timeZone)}`, abs: formatWhen(new Date(c.lastSeenAt), now, cfg.timeZone) } : null,
    fed: c.lastFedAt
      ? { text: `Last fed ${formatSince(new Date(c.lastFedAt), now, cfg.timeZone)}`, abs: formatWhen(new Date(c.lastFedAt), now, cfg.timeZone), by: c.lastFedBy }
      : null,
    fedRecent: !!c.lastFedAt && now.getTime() - new Date(c.lastFedAt).getTime() < 180 * 60_000,
    followUpNote: note,
    followUpClaim: claim,
  };
}

export async function loadHome(tx: Tx, now: Date, cfg: StatusConfig, who: { neighbourhood: string; isDemo: boolean; isGuest: boolean; viewerId?: string }): Promise<HomeData> {
  const cats = withStatus(await listCats(tx, now), now, cfg);
  const mapZones = await listMapZones(tx);
  const drawable = new Set(mapZones.map((z) => z.id));
  const followUps = await openFollowUps(tx);
  const noteFor = new Map<string, string | null>();
  const claimFor = new Map<string, string | null>();
  for (const f of followUps) {
    if (noteFor.has(f.catId)) continue;
    noteFor.set(f.catId, f.note ?? null);
    claimFor.set(f.catId, f.state !== "claimed" ? null : f.assigneeId === who.viewerId ? "You said you'll check" : `${f.assigneeName ?? "A neighbour"} said they'll check`);
  }
  const ordered = [...cats].sort((a, b) => attentionRank(a.status) - attentionRank(b.status) || a.name.localeCompare(b.name));
  const zones: HomeZone[] = mapZones.map((z) => {
    const [x, y] = project(z.lon, z.lat);
    return { id: z.id, name: z.name, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  });
  const activity: HomeActivity[] = (await recentActivity(tx, now, 8)).map((a) => ({
    id: a.id, catId: a.catId,
    text: `${a.catName} · ${EVENT_LABEL[a.eventType]}${a.eventType !== "seen" && !a.directlySeen ? " (cat not seen)" : ""} · ${a.authorName}`,
    when: formatSince(new Date(a.occurredAt), now, cfg.timeZone),
    abs: formatWhen(new Date(a.occurredAt), now, cfg.timeZone),
  }));
  const album = await loadAlbum(tx, who.isGuest);
  const earned = albumOrder(album.cards.filter((c) => c.stage !== "browse" && c.catState === "active" && !c.mapHidden));
  const met = new Set(earned.map((c) => c.catId));
  // A guest with nothing collected yet is offered one fictional sample encounter. Members are never pointed at a cat.
  const sample = who.isGuest && album.active && !earned.length
    ? ordered.find((c) => c.name === "Ginger" && c.onMap) ?? ordered.find((c) => c.onMap && !c.status.needsHelp) ?? null
    : null;
  return {
    neighbourhood: who.neighbourhood, isDemo: who.isDemo, isGuest: who.isGuest,
    game: album.active,
    collection: earned.map((c) => ({ catId: c.catId, name: c.name, photoId: c.portraitPhotoId, focus: c.portraitFocus, stage: c.stage as "met" | "helping" | "friend", base: c.base, metOn: c.metOn })),
    invite: sample ? { catId: sample.id, name: sample.name, photoId: sample.portraitPhotoId } : null,
    cats: ordered.map((c) => ({ ...toHomeCat(c, now, cfg, noteFor.get(c.id) ?? null, claimFor.get(c.id) ?? null, drawable), met: met.has(c.id) })),
    zones,
    areas: await listZones(tx),
    needsHelp: cats.filter((c) => c.status.needsHelp).length,
    together: who.isGuest || !features().fieldbook ? null : await yishunTogether(tx).catch(() => null),
    activity,
    nowLocal: toLocalInput(now, cfg.timeZone),
  };
}
