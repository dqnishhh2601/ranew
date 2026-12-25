# The running app beside the three reference boards

The boards: `C_Map_and_Collect.png` (the foundation), `A_Neighbourhood_Explorer.png` (its map pins and compact
first-encounter prompt) and `B_Field_Journal.png` (its photo comparison and encounter stamps). Each board has four
phone panels. The app was captured at 390×844 in a fresh browser by `npm run capture:after`, which plays the whole
guest game, and each capture was placed beside the board panel it answers:

    python -I scripts/evidence/compare-boards.py <boards folder> docs/evidence/v3/after/390x844 docs/evidence/v3/compare

The sheets are in `compare/`. That folder is not committed, because the boards were supplied for this work and are
not part of the repository; the app's own captures are in `after/`.

This is a judgement made by looking at the sheets, by the same party that built the screens. **No person outside
the team has compared them, and human usability is unverified.**

## What was wrong at the first comparison, and what was changed

The first set of sheets (before this round of changes) showed five material differences. Each was changed in the
app, captured again and compared again; the "now" column describes the second comparison.

| Area | Board | App at the first comparison | Changed to | Now |
|---|---|---|---|---|
| Map | A drawn neighbourhood: slab blocks, rain trees, shelters, water and broad paths | A flat street plan: thin roads and hundreds of tiny building outlines | While the town is in view the map draws 33 large block clusters and waterside shelters (placed from real building density and shoreline), broad cream roads and larger canopies, and leaves out the smallest streets and the outlines; zooming in brings the real outlines back (`YishunMap.tsx`, `scripts/map/decorate.ts`) | Reads as a drawing of a neighbourhood. Still flatter than the board: see below |
| Collection tray on the map | Three large cards | Cards 76 px wide under a heading row | The heading stands beside the cards; cards are 92 px wide (116 px on a desktop) | Larger, with the map still at 60.7% of the screen. The board's are about 110 px |
| Scan, first encounter | Photo, one question, two buttons, all on one screen | A three-line explanation pushed the second button under the navigation bar | Explanation cut to one sentence that still says it is scripted and not a recognition result | Both answers on one screen |
| Evolved card | The whole cat inside a drawn scene, in an ornate gold frame, filling the screen | The photograph cropped to the cat's head, a plain gold frame with leaves at the corners, 304 px wide | A grown card puts the photograph in a window under a drawn Yishun (morning sky, blocks, a sheltered walkway, a lamp, rain trees; an evening sun with rays when complete). A wide photograph gets a wide window that shows the whole cat. The reveal card is sized to the screen (up to 336 px) with a glow and sparkles | Same composition as the board: scene above, whole cat below, name plate, flowers over the lower corners |
| First card | The whole cat, with wall above it | Cropped to the head | A wide photograph is shown whole, standing on the name plate, over a soft copy of itself | The whole cat is visible |
| Task screen | (not on the boards) | Text only | The card and a three-step progress strip head the task | The task is visibly about the card |

## Area by area, as it stands

**Map.** Hierarchy matches board C: the place name over the map, photo pins with name plates, the collection at the
foot, five destinations with a raised Scan. Colour matches (petrol frame, warm ivory, tangerine, gold). What still
differs: the board is a painted, isometric scene with light and shadow; the app draws real Yishun geometry from
above with small oblique drawings standing on it, in flat colour. The app also carries controls the board leaves
out and the product needs: Map / List, zoom buttons, the "Needs help" filter, Report, the "Last seen · Approximate
areas" caption and the OpenStreetMap credit. Pins are 72 px across; the board's are about 84 px, and at that size
they overlap on a 320 px phone.

**Pins (board A).** Photo in a ring with a name plate and a pointer, as on A. A red ring and a warning mark only
where a cat needs a check; a small ink stamp where the player has met the cat. The app never marks an unmet cat as
a target, so there is no "go here" styling.

**First-encounter prompt (board A).** One compact "Meet Ginger" card with the portrait and one action, as on A,
plus the words "Fictional sample" that A does not have.

**Scan.** The photograph with viewfinder corners, the portrait beside "Is this Ginger?", a tangerine primary
button and an outlined "Not sure", as on C. Differences that are deliberate: the first button says "Yes, this is
Ginger" and saving the sighting is the next step, because confirming who the cat is must stay separate from saving;
a label says the sample is scripted. There is no bell: the app has no notifications, and a dead control was not
added.

**Photo comparison (board B).** With real matching, the person's own crop is shown beside the selected reference,
with up to three candidate tiles under it, "None of these" and a manual search. B shows the candidates as a row of
stamps under one large photo; the app puts the two photographs side by side at equal size, which is the comparison
the brief asks for.

**Collection.** One large front card on the petrol ground with leaf sprays behind it, the stage under it and "Help
Ginger" as the tangerine action, as on C. The board shows two more cards; the app shows other cards only once they
have been earned, so a new player sees one.

**Encounter stamp (board B).** A round ink stamp with the place, "MET" and the date, pressed on the card's shoulder
with a short animation; it stays on the card at every later stage. C draws a rectangular "Met" ticket on the name
plate instead; the round stamp was kept because it also marks the pin on the map.

**Evolution.** Three artworks for one card (ivory arch; morning scene; evening scene with rays and fuller flowers),
and a screen to look back at the earlier ones. The board's evolved card is more ornate: a moulded frame with a
filigree foot and a painted scene with depth. The app's frame is a gradient gold line and its scene is flat vector
drawing.

**Illustration.** Everything drawn is original SVG made for this app: blocks with no numbers, rain trees, shelters,
lamps, hibiscus, leaves, clouds, sun. Nothing is generated at run time and no board image is used anywhere in the
app. The boards' illustrations are richer than hand-authored vector shapes; that difference remains.

**Photographs.** The team's own photographs, served through the access-checked route, never retouched or cut out.
The boards show the cat cut out and repainted into a scene; the app does not alter a photograph, so the cat stays
inside a window.

**Typography.** Fredoka for titles, names and buttons, close to the boards' rounded display face; body text in the
system face at 16 px or more. Weights were raised where white sits on tangerine so that contrast holds.

**Navigation.** Map, Collection, Scan, Community, Profile, with Scan raised in a tangerine circle and the current
destination in tangerine with an underline, as on C.

## Verdict

Closer to board C than at the first comparison in every area that was changed, and the same in hierarchy, colour,
navigation and card composition. Not equal to it in illustration: the boards are painted scenes, and the app's map
and cards are flat vector drawings over real geometry and unaltered photographs. Whether that is close enough is
for the people who commissioned it to say.
