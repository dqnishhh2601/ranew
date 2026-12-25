import { describe, expect, it } from "vitest";
import type { HomeCat, HomeZone } from "@/lib/home";
import { MAP_BOUNDS, MAP_H, MAP_W, insideMap, project } from "@/lib/map/projection";
import { clampView, fitZones, groupByZone, reveal, toScreen, zoomAt, zoomLimits, ZOOM_OUT_ROOM } from "@/lib/map/view";

const zones: HomeZone[] = [
  { id: "park", name: "Yishun Park", x: 675, y: 512 },
  { id: "central", name: "Yishun Central", x: 475, y: 390 },
  { id: "khatib", name: "Khatib", x: 425, y: 690 },
  { id: "chong-pang", name: "Chong Pang", x: 360, y: 300 },
  { id: "east", name: "Yishun East", x: 765, y: 375 },
];
function cat(i: number, over: Partial<HomeCat> = {}): HomeCat {
  const zone = zones[i % zones.length];
  return {
    id: `cat-${i}`, name: `Cat ${i}`, photoId: null, zoneId: zone.id, zoneName: zone.name, onMap: true, areaNote: null,
    needsHelp: i % 3 === 0, reason: i % 3 === 0 ? "No feed logged today" : null, reasonDetail: null, suggest: "feed",
    seen: { text: "Last seen today, 8:00 am", abs: "Today, 8:00 am" }, fed: null, fedRecent: false, followUpNote: null, ...over,
  };
}
const many = (n: number) => Array.from({ length: n }, (_, i) => cat(i));

describe("projection", () => {
  it("puts the bounds' corners on the drawing's corners, north up", () => {
    expect(project(MAP_BOUNDS.west, MAP_BOUNDS.north).map(Math.round)).toEqual([0, 0]);
    expect(project(MAP_BOUNDS.east, MAP_BOUNDS.south).map(Math.round)).toEqual([MAP_W, MAP_H]);
  });
  it("places Yishun MRT inside the map and somewhere far away outside it", () => {
    expect(insideMap(103.835, 1.4294)).toBe(true);
    expect(insideMap(103.95, 1.35)).toBe(false);
  });
});

describe("markers by broad zone", () => {
  for (const n of [6, 50, 250]) {
    it(`${n} cats become at most one marker per zone, and no cat is lost or drawn twice`, () => {
      const cats = many(n);
      const groups = groupByZone(cats, zones);
      expect(groups.length).toBeLessThanOrEqual(zones.length);
      expect(groups.reduce((s, g) => s + g.cats.length, 0)).toBe(n);
      expect(new Set(groups.flatMap((g) => g.cats.map((c) => c.id))).size).toBe(n);
      expect(groups.reduce((s, g) => s + g.attention, 0)).toBe(cats.filter((c) => c.needsHelp).length);
      // every marker sits exactly on its zone's predetermined centre: there is no per-cat position to leak
      for (const g of groups) expect(zones).toContainEqual(g.zone);
    });
  }
  it("the Needs help filter keeps only those cats and the same count", () => {
    const cats = many(50);
    const groups = groupByZone(cats, zones, true);
    expect(groups.flatMap((g) => g.cats).every((c) => c.needsHelp)).toBe(true);
    expect(groups.reduce((s, g) => s + g.cats.length, 0)).toBe(cats.filter((c) => c.needsHelp).length);
  });
  it("leaves out cats with no dated sighting in an area, a hidden zone, or a hidden cat", () => {
    const cats = [cat(0), cat(1, { onMap: false, zoneId: null, areaNote: "Area unknown" }), cat(2, { zoneId: "not-a-drawable-zone" })];
    expect(groupByZone(cats, zones).flatMap((g) => g.cats.map((c) => c.id))).toEqual(["cat-0"]);
  });
});

describe("viewport", () => {
  const phone = { w: 390, h: 420 };
  it("keeps the centre over the drawn map and shows at most a bounded strip of plain lawn beyond it", () => {
    // The rule changed with the full-bleed map: large pins and floating panels need a little more room, so the view may
    // zoom out to ZOOM_OUT_ROOM of "the drawing fills the screen". What must still hold: the zoom stays in its limits,
    // the centre never leaves the drawing, and the part of the screen beyond the drawing is bounded by that room.
    for (const v of [{ k: 0.01, x: -500, y: -500 }, { k: 9, x: 5000, y: 5000 }, { k: 0.6, x: 0, y: MAP_H }]) {
      const c = clampView(v, phone);
      const { min, max } = zoomLimits(phone);
      expect(c.k).toBeGreaterThanOrEqual(min);
      expect(c.k).toBeLessThanOrEqual(max);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(MAP_W);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThanOrEqual(MAP_H);
      const beyondX = Math.max(0, phone.w / c.k - MAP_W), beyondY = Math.max(0, phone.h / c.k - MAP_H);
      expect(beyondX / (phone.w / c.k)).toBeLessThanOrEqual(1 - ZOOM_OUT_ROOM + 1e-6);
      expect(beyondY / (phone.h / c.k)).toBeLessThanOrEqual(1 - ZOOM_OUT_ROOM + 1e-6);
      // at or beyond "the drawing fills the screen" nothing outside the drawing is shown, as before
      if (c.k >= min / ZOOM_OUT_ROOM - 1e-9) {
        expect(c.x - phone.w / 2 / c.k).toBeGreaterThanOrEqual(-1e-6);
        expect(c.x + phone.w / 2 / c.k).toBeLessThanOrEqual(MAP_W + 1e-6);
        expect(c.y - phone.h / 2 / c.k).toBeGreaterThanOrEqual(-1e-6);
        expect(c.y + phone.h / 2 / c.k).toBeLessThanOrEqual(MAP_H + 1e-6);
      }
    }
  });
  it("the opening view has every zone on screen at 320, 390 and 430 wide", () => {
    for (const size of [{ w: 320, h: 300 }, { w: 390, h: 480 }, { w: 430, h: 560 }, { w: 1000, h: 800 }]) {
      const v = fitZones(zones, size);
      for (const z of zones) {
        const s = toScreen(z, v, size);
        expect(s.left).toBeGreaterThan(0);
        expect(s.left).toBeLessThan(size.w);
        expect(s.top).toBeGreaterThan(0);
        expect(s.top).toBeLessThan(size.h);
      }
    }
  });
  it("zooming keeps the point under the finger still", () => {
    const v = fitZones(zones, phone);
    const at = { left: 200, top: 210 };
    const before = { x: v.x + (at.left - phone.w / 2) / v.k, y: v.y + (at.top - phone.h / 2) / v.k };
    const z = zoomAt(v, phone, 1.3, at);
    const after = { x: z.x + (at.left - phone.w / 2) / z.k, y: z.y + (at.top - phone.h / 2) / z.k };
    expect(after.x).toBeCloseTo(before.x, 3);
    expect(after.y).toBeCloseTo(before.y, 3);
  });
  it("revealing a selected zone brings it inside the clear part of the screen", () => {
    const start = clampView({ k: 1.2, x: 800, y: 900 }, phone);
    const v = reveal(start, phone, zones[3]);
    const s = toScreen(zones[3], v, phone);
    expect(s.left).toBeGreaterThanOrEqual(47);
    expect(s.left).toBeLessThanOrEqual(phone.w - 47);
    expect(s.top).toBeGreaterThanOrEqual(77);
    expect(s.top).toBeLessThanOrEqual(phone.h - 123);
  });
});
