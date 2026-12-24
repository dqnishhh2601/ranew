// Pure map-view maths: grouping cats by broad zone, and keeping the viewport inside the drawn map.
// Kept free of React so the 6 / 50 / 250 marker cases can be unit-tested.
import type { HomeCat, HomeZone } from "../home";
import { MAP_H, MAP_W } from "./projection";

export interface ZoneGroup {
  zone: HomeZone;
  cats: HomeCat[];
  /** Cats in this group that meet the shared Needs help predicate. */
  attention: number;
}

/**
 * One marker per broad zone. Cats seen in the same zone always form one cluster: they share the zone's
 * predetermined centre, so there is nothing to spread out and no position is ever jittered or invented.
 * Cats that may not be drawn (no dated sighting with an area, hidden zone, hidden cat) are left out here
 * and listed under "Area unknown" / "Area hidden" in List.
 */
export function groupByZone(cats: HomeCat[], zones: HomeZone[], needsHelpOnly = false): ZoneGroup[] {
  const byId = new Map(zones.map((z) => [z.id, z]));
  const groups = new Map<string, ZoneGroup>();
  for (const cat of cats) {
    if (!cat.onMap || !cat.zoneId) continue;
    if (needsHelpOnly && !cat.needsHelp) continue;
    const zone = byId.get(cat.zoneId);
    if (!zone) continue;
    let g = groups.get(zone.id);
    if (!g) groups.set(zone.id, (g = { zone, cats: [], attention: 0 }));
    g.cats.push(cat);
    if (cat.needsHelp) g.attention++;
  }
  return [...groups.values()];
}

export interface View {
  /** Screen pixels per map unit. */
  k: number;
  /** Map-unit coordinates at the centre of the viewport. */
  x: number;
  y: number;
}

export interface Size { w: number; h: number }

/** Zoom is restricted: never further out than the drawn map, never closer than about a kilometre across a phone. */
export function zoomLimits(size: Size): { min: number; max: number } {
  const min = Math.max(size.w / MAP_W, size.h / MAP_H);
  return { min, max: Math.max(min * 1.5, 1.35) };
}

export function clampView(v: View, size: Size): View {
  const { min, max } = zoomLimits(size);
  const k = Math.min(max, Math.max(min, v.k));
  const halfW = size.w / 2 / k, halfH = size.h / 2 / k;
  return {
    k,
    x: Math.min(MAP_W - halfW, Math.max(halfW, v.x)),
    y: Math.min(MAP_H - halfH, Math.max(halfH, v.y)),
  };
}

/** Screen space kept clear around the fitted zones: the chips at the top, a marker's label below it, the zoom buttons. */
export const FIT_PAD = { top: 78, bottom: 112, left: 48, right: 64 };

/** A view that shows every given zone with room for the markers, their labels and the map's own controls. */
export function fitZones(zones: { x: number; y: number }[], size: Size, pad = FIT_PAD): View {
  if (!zones.length || size.w < 2 || size.h < 2) return clampView({ k: 0, x: MAP_W / 2, y: MAP_H / 2 }, size);
  const xs = zones.map((z) => z.x), ys = zones.map((z) => z.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const availW = Math.max(40, size.w - pad.left - pad.right), availH = Math.max(40, size.h - pad.top - pad.bottom);
  const k = Math.min(availW / Math.max(1, maxX - minX), availH / Math.max(1, maxY - minY), 0.9);
  const kk = Math.min(zoomLimits(size).max, Math.max(zoomLimits(size).min, k));
  // Centre the zones in the clear area rather than in the whole viewport.
  return clampView({ k: kk, x: (minX + maxX) / 2 - (pad.left - pad.right) / 2 / kk, y: (minY + maxY) / 2 - (pad.top - pad.bottom) / 2 / kk }, size);
}

export function toScreen(p: { x: number; y: number }, v: View, size: Size): { left: number; top: number } {
  return { left: (p.x - v.x) * v.k + size.w / 2, top: (p.y - v.y) * v.k + size.h / 2 };
}

/** Zoom by `factor`, keeping the map point under the given screen position fixed. */
export function zoomAt(v: View, size: Size, factor: number, at: { left: number; top: number } = { left: size.w / 2, top: size.h / 2 }): View {
  const { min, max } = zoomLimits(size);
  const k = Math.min(max, Math.max(min, v.k * factor));
  const ux = v.x + (at.left - size.w / 2) / v.k, uy = v.y + (at.top - size.h / 2) / v.k;
  return clampView({ k, x: ux - (at.left - size.w / 2) / k, y: uy - (at.top - size.h / 2) / k }, size);
}

/** Pan just enough to bring a zone inside the comfortable part of the viewport (so a selected marker is never at the edge). */
export function reveal(v: View, size: Size, p: { x: number; y: number }, margin = { x: 48, top: 78, bottom: 124 }): View {
  const s = toScreen(p, v, size);
  // on a very short map the margins give way, so the marker itself always ends up fully on screen
  // (48 above the centre holds the photo, its ring and the attention badge; 60 below holds the name label)
  const room = Math.max(0, size.h - 108);
  const total = margin.top + margin.bottom;
  if (total > room) margin = { x: margin.x, top: 48 + (margin.top - 48) * room / total, bottom: 60 + (margin.bottom - 60) * room / total };
  let dx = 0, dy = 0;
  if (s.left < margin.x) dx = s.left - margin.x;
  else if (s.left > size.w - margin.x) dx = s.left - (size.w - margin.x);
  if (s.top < margin.top) dy = s.top - margin.top;
  else if (s.top > size.h - margin.bottom) dy = s.top - (size.h - margin.bottom);
  if (!dx && !dy) return v;
  return clampView({ k: v.k, x: v.x + dx / v.k, y: v.y + dy / v.k }, size);
}
