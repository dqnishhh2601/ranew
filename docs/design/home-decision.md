# Home: two compositions, one kept

Both compositions are working views of the same data and the same components, not mock-ups. The kept one is the
default; the other still renders at `/?v=b` so the comparison can be repeated. Screenshots and numbers below are
written by `e2e/00-entry-home.spec.ts` at 390×844 on every run.

| | A — photo strip + one-line sheet (kept) | B — no strip, sheet steps through cats |
|---|---|---|
| Collapsed | ![A collapsed](../evidence/release/home/a-collapsed-390.png) | ![B collapsed](../evidence/release/home/b-collapsed-390.png) |
| Cat selected | ![A selected](../evidence/release/home/a-selected-390.png) | ![B selected](../evidence/release/home/b-selected-390.png) |

## What was compared

| Question | A | B | Which is better |
|---|---|---|---|
| Can a neighbour see every cat's face without doing anything? | Yes: the strip is always there, in needs-help order | No: only cats whose marker is in view, and clustered cats show as a number | A |
| Taps to open a named cat that is not first in line (Pepper) | 1 (tap the face) | one press of "Next cat" per cat in between (count in the measurements file), or find the marker | A |
| Cats with no area on the map ("Area unknown", or hidden by a moderator) | Reachable from the strip like any other | Reachable only by stepping, or from List | A |
| Map height, nothing selected | Shorter by the strip (about 100 px) | Taller | B |
| Map height, cat selected | Shorter; on short screens the strip is put away while the sheet is open | Taller | B |
| Does it match the team's sketch (portraits beside the map)? | Yes | No | A |
| Controls to learn | Strip, markers, sheet | Markers, sheet, previous/next | about equal |
| Selected cat → Feed or Sighting saved | 2 taps | 2 taps | equal |

Exact pixel heights and tap counts for the latest run are in
[`docs/evidence/release/home/measurements.json`](../evidence/release/home/measurements.json).

## Decision

**A is kept.** The job of this screen is "who needs someone today, and have they been seen?". Faces answer that
faster than markers, and the strip is the only place where a clustered or map-hidden cat is one tap away. B's
taller map is a real advantage, and it was partly bought back in A: the strip hides on short screens while a
sheet is open, the Needs help control steps aside while a sheet is open, and the map refits itself to the space
that is left until the person moves it.

What A costs, stated plainly: on a 320×568 phone with a cat selected the map is a narrow band. It still shows the
selected marker in full (tested), but there is little context around it.

## Things both share, and why

- **One sheet.** Collapsed it is one line ("3 cats need a check" + "Start with Kopi"). It never stacks.
- **One filter.** "Needs help" with its count; the same control in Map and List.
- **Markers sit at area centres, never where a cat was seen.** The page the browser receives holds area names
  and positions on the drawing for a handful of approved areas; there are no coordinates in it for any cat, for
  any kind of user (tested for a verified caretaker and for a guest).
- **Red is never alone.** A red ring always comes with an exclamation badge and words.
- **Back closes the sheet.** The first selection adds one history entry; moving between cats replaces it.

## Why a drawn map instead of map tiles

The specification allows "a lighter georeferenced local SVG/GeoJSON map with equivalent controls". That is what
this is: roads, water, parks, rail and building blocks from an OpenStreetMap extract of Yishun, simplified at
build time into one 305 kB file (102 kB compressed) and drawn as SVG. Reasons: no key and no tile server to pay
for or scrape; nothing third-party is contacted when someone opens the map; it works in every browser tested
without WebGL; and no downloaded binary had to be run to make it (the build script is in `scripts/map/`). What
it gives up: no street-level zoom and no search. For "which broad area" that is the right trade. Attribution
("© OpenStreetMap", linked to the licence page) is on the map at all times.
