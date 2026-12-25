# Ranew v3: independent design review

Reviewer role: senior product designer who did not build the app. Date: 25 December 2026.

**Human usability unverified.** No human users were involved in this review. Every judgement below comes from reading 23 static screenshots and three reference boards. Nothing here is a usability finding.

## 0. What was reviewed and the limits of this review

- **Screens:** `.data/tmp/walk/01-login.png` to `23-profile.png`, 390×844 px, device pixel ratio 1 (checked: each file is 390×844 pixels). All 23 were read.
- **Targets:** `C_Map_and_Collect.png` (primary), `A_Neighbourhood_Explorer.png`, `B_Field_Journal.png` and `HANDOFF.md`, in the owner's reference folder.
- **Source code:** not edited. I read a few lines of `src/app/globals.css`, `src/app/layout.tsx`, `src/components/home/YishunMap.tsx` and `src/components/collect/CollectCard.tsx` only to quote real token values instead of guessing them. Where a number comes from the source it says "from source". Every other size is an **estimate read off a 1× screenshot** and is marked "est.".
- **Not seen, so not judged:** motion and transitions, focus rings, reduced-motion behaviour, 320 px and 430 px widths, desktop, the caretaker (signed-in) screens, real camera scan results, and error and loading states other than the one wrong-answer state.
- **Capture problems that limit the evidence:**
  - `11-task2.png` shows the same content as `07-task1.png` ("Profile correction · task 1 of 3", "Story day 1"). It is either a stale capture or a stale render. The builders should check which.
  - `14-task3.png` shows task **2** of 3 ("Coordination", "Story day 2"). The task 3 question screen is not in the set at all, so it is unreviewed.
  - The coloured fringes around large headings are sub-pixel font smoothing from the 1× capture, not a text shadow. I did not count them as a defect.
  - Photos look soft in the cards. At 1× I cannot tell whether that is the capture or the image source. Check on a real phone.

## 1. Part 1: the three public sources

### How they were read

All three were read with the web fetch tool, which returns a paraphrased extraction of the page, not the verbatim text. The rules below are therefore **paraphrases**, and any number in them is as the tool reported it. I ran nothing from any repository. Their content was treated as reference material only.

| Source | Reached | Files read |
|---|---|---|
| `pbakaus/impeccable` | Yes | Repository front page (README), `skill/SKILL.src.md`, `skill/reference/craft-floor.md`, `typeset.md`, `colorize.md`, `layout.md`, `animate.md`, `polish.md`, `critique-rubric.md` |
| `anthropics/skills` | Yes | `skills/frontend-design/SKILL.md` |
| `vercel-labs/web-interface-guidelines` | Yes | `README.md` on `main` |

Not read, and not guessed:

- `pbakaus/impeccable`: the other reference files in `skill/reference/` (about 37, including `critique.md`, `audit.md`, `delight.md`, `harden.md`, `onboard.md`, `adapt.md`). The directory listing I saw has **no file named for "interaction" or "spacing"**. Interaction rules below come from the "States" line of `craft-floor.md` and the "Interaction and state" part of `polish.md`. Spacing rules come from `layout.md` and `craft-floor.md`. The anti-pattern list is the "Refuse" section of `craft-floor.md` plus one sentence in the README.
- `vercel-labs/web-design-guidelines`: I did not check whether a repository of that name exists. The `web-interface-guidelines` README was reachable and is the list used here.

### 1.1 `pbakaus/impeccable`: rules that matter for this app

| # | Rule (paraphrased) | File |
|---|---|---|
| I1 | A pinned brief or committed visual world overrides the defaults, except the bans. (So board C's pill buttons and gold frames are allowed. The bans still apply.) | `skill/reference/craft-floor.md` |
| I2 | Type: clear scale and weight steps, balanced headings, test real copy at every width and fix overflow. Use `text-wrap: balance` on headings and short centred blocks. Hard-break headings only between phrases. | `craft-floor.md`, `typeset.md` |
| I3 | Roles (heading, body, label, metadata) must be distinguishable at a glance, and the same role must look the same on every screen. | `typeset.md` |
| I4 | Light text on dark needs slightly more line height, a little more tracking and sometimes one step more weight. Body at least 16 px. Prose 45 to 75 characters. | `typeset.md` |
| I5 | The strongest colour owns one deliberate role. The primary action's colour is not spent on decoration. Rarity gives an accent its force. | `colorize.md` |
| I6 | On coloured surfaces, tint secondary text from the surface hue, never plain grey. Body contrast at least 4.5:1, large text 3:1, controls and icons 3:1. | `craft-floor.md`, `colorize.md` |
| I7 | Spacing: tight inside a group, generous between groups, a deliberate rhythm instead of one repeated gap. Group by proximity before adding containers. The squint test must show primary, secondary and groups in order. | `layout.md`, `craft-floor.md` |
| I8 | Banned: identical icon + heading + text card grids as page structure, and nested cards. Also refused by default: over-rounding, ghost cards, soft rounded rectangles standing in for content. Declare elevation once (border **or** shadow). | `craft-floor.md` |
| I9 | Banned: emoji or Unicode glyphs as icons. Use one icon family with one stroke weight. Banned: a geometric mask faking an organic photo cut-out. Illustration must be crisp geometric vector or real illustration, not sketchy filler. | `craft-floor.md` |
| I10 | Motion: one authored focal moment, not scattered effects. Feedback 100 to 150 ms, state change 150 to 300 ms, a focal entrance 500 to 800 ms, with a reduced-motion path that keeps the feedback. Cognitive load: do not make people remember an earlier screen to judge the current one ("memory bridge"). | `animate.md`, `critique-rubric.md` |

README tells it names: one sans for everything, purple-to-blue gradients, cards nested in cards, grey text on coloured backgrounds, a rounded-square icon tile above every heading.

### 1.2 `anthropics/skills`, `frontend-design`: rules that matter for this app

All from `skills/frontend-design/SKILL.md`.

| # | Rule (paraphrased) |
|---|---|
| F1 | Open with the subject's most characteristic element. The first thing seen should be the thing the product is about. |
| F2 | Typography carries the personality. Use one or two clearly distinct families, each chosen on purpose, with a deliberate scale. |
| F3 | Treat a headline as an active design element. Keep lines under about 80 characters. |
| F4 | Borders, dividers, numbering and labels must carry information. Do not add labels above content out of habit. |
| F5 | Template chrome to avoid unless the brief asks for it: identical rounded cards with one radius, eyebrow labels, middle-dot metadata strings, arrows on links and buttons, tinted near-black as a default. |
| F6 | Spend boldness in one place. Make one element memorable and keep the rest disciplined. Remove one thing before finishing. |
| F7 | Motion: one orchestrated moment. Motion that answers a user's action is welcome. |
| F8 | Copy: name things as the user would, keep one name for one action through the whole flow, give each piece of text one job. Empty states are invitations to act. |
| F9 | Quality floor: responsive, visible focus, reduced motion, accessible contrast, harmonious colour. |

### 1.3 `vercel-labs/web-interface-guidelines`: rules that matter for this app

All from `README.md`.

| # | Rule (paraphrased) | Section |
|---|---|---|
| V1 | Touch targets at least 44 px on mobile. Anything that looks interactive must be interactive. | Interactions |
| V2 | Sticky headers, footers and overlays must not cover the focused element. Respect safe areas with `env()` insets. | Interactions, Layout |
| V3 | Keep state in the URL (tabs, filters, expanded panels, map view) so refresh, share and Back work. | Interactions |
| V4 | Every gesture (pan, pinch, swipe) needs a tap and keyboard alternative. | Interactions |
| V5 | Align every element on purpose, and correct optically by a pixel where geometry looks wrong. Balance icon and text weight in a lockup. | Layout |
| V6 | Design empty, sparse, dense and error states. Every screen offers a next step. Layouts must survive short and very long content. | Content |
| V7 | Avoid widows and orphans. Do not rely on colour alone for status. | Content |
| V8 | Shadows in at least two layers. Child radius no larger than, and concentric with, its parent. Tint borders and shadows toward the background hue. | Design |
| V9 | Set `color-scheme: dark` on a dark theme and make `theme-color` match the page background. | Design |
| V10 | Honour `prefers-reduced-motion`. Animate only to show cause and effect or for deliberate delight. Never `transition: all`. | Animations |

Two of the sources disagree on one point: impeccable says declare elevation once (border or shadow), Vercel says combine a semi-transparent border with a shadow. For this app the board decides: C's panels use a soft shadow with a faint rim, so a rim plus shadow is fine, but a visible 1 px mint outline on every panel is not what the board shows.

## 2. Part 2: screen by screen against board C

Severity: **High** = the owner would reject on sight. **Medium**. **Low**.

Scale note for the boards: one phone in board C is about 440 px wide on the board (est.), so board sizes are multiplied by about 0.89 to compare with 390 px screenshots. All board sizes are estimates.

### 2.1 Home and map (`02-home-invite.png`, `20-home-continue.png`) against C panel 1 and A panel 1

| ID | What is wrong | Violates | Fix | Sev. |
|---|---|---|---|---|
| H1 | **The collection tray is one tiny card and an empty box.** In `20-home-continue.png` the tray is about 365×170 px (est.) and holds one card about 78×105 px (est.). About 70% of the panel is empty petrol. The card's name is clipped and unreadable (it reads "Ginge" with the stamp on top of the last letter). | Board C panel 1: three cards of about 115×133 px (est. at 390) with ivory name plates fill the tray. V6 (sparse state). F8 (empty state as invitation). | Make the tray card a purpose-built small card, not a shrunken full card: 104×136 px, photo arch on top, ivory plate 32 px tall, name in Fredoka 600 at 15 px, no stamp at this size (use a 16 px gold corner mark for the stage). Fill the rest of the row with the other cats already shown as photo pins on the map, as plain ivory photo tiles labelled with the name and "Say hello". They are photos, not silhouettes, and there is no count. Replace "All 1" with "See all". | **High** |
| H2 | **First-run Home does not show a single card, so nothing says "collect".** `02-home-invite.png` reads as a cat-monitoring map with two red alerts and a promo strip. The words "play", "collect" and "card" do not appear. The invitation's action is a bare 48 px (est.) arrow disc. | F1 (open with the most characteristic element). Board C panel 1 (cards on the Home screen). Owner: "character progression". | Put the invitation in the same tray position and shape as H1: Ginger's photo in the arch card frame at 104×136 px on the left, then "Meet Ginger" (Fredoka 700, 24 px) and one line, "Your first card. A fictional sample, no camera needed." Replace the arrow disc with a labelled tangerine pill, "Meet Ginger", 48 px tall. One layout for both states means the tray never changes position between first run and return. | **High** |
| H3 | **The map is a pastel street map, not a place.** Ground is a pale yellow-green, buildings are cream on cream, and hundreds of tiny building footprints and minor roads make even noise across the whole view. The cream and lime map sits under petrol chrome with no tonal link, so the chrome looks pasted on. | Board C and A panel 1 (deep greens, few broad paths, landmark buildings, strong water). Owner: "do not reduce visual complexity into generic UI". I7 (squint test: pins should lead, here the building texture competes). | See section 3.7 for the cheap SVG list. In short: deepen the greens, hide minor roads and small footprints at the default zoom, extrude the remaining footprints by a few pixels, enlarge the landmark sprites, add an edge vignette in petrol. | **High** |
| H4 | **Road names are printed on the map** ("Yishun Avenue 7", "Yishun Avenue 1"), rotated, about 11 px (from source: `text-[0.6875rem]`), dark green on green. They are the least legible text in the product. | `HANDOFF.md` line 9: "Omit street-level identifiers". Stated constraint: no street-level identifiers. I4 (body at least 16 px; these are 11 px). | Remove road-name labels. If orientation is needed, use three or four broad area names in Fredoka 600, 13 px, ivory with a 2 px petrol halo ("Yishun Park", "Pond side"). If the team reads the constraint as applying only to cat locations, the owner should confirm that in writing. Until then treat as High. | **High** |
| H5 | **Red is the loudest colour on Home.** Two of five pins have a thick red ring (about 4 px est.) and a red "!" badge, and there is a "Needs help 2" pill. Red outweighs both gold and the tangerine action. | I5 (strongest colour owns one role). `HANDOFF.md`: "Use A's red icon and outline": in A it is one small badge and a thin outline. | Keep the gold ring on every pin. Mark need with the red badge (20 px) and a 2 px red outline only. | Medium |
| H6 | **The "Yishun Park" pin is hard to read.** It is a place name on a pin that otherwise carries cat names. A second photo peeks out behind it and the count badge "2" is half hidden under the name plate. | V5 (deliberate alignment). I3 (same role looks the same). | Stack the two photos with a clear 12 px offset, put the count badge at the top right like the "!" badge, and label it "2 cats" in the plate. | Medium |
| H7 | **The Pepper pin is cut by the right edge and sits under the zoom buttons.** | V5, V6. | Pad the initial fit: 72 px right, 120 px top, 260 px bottom (the tray), so no pin starts under chrome. | Medium |
| H8 | **A decorative block sprite sits at the tip of Ginger's pin** in both Home screenshots. A pointed pin tip on a drawn block reads as "this block", which is the opposite of "approximate area". | Constraint: broad areas only, never exact spots. | Keep a sprite-free radius of at least 40 px around every pin anchor. Draw a soft area disc under each pin (ivory at 18%, about 90 px across) so the pin stands on an area, not a point. | Medium |
| H9 | **Too much floating chrome.** Title, Map/List switch, two chips in two different styles (one dark, one ivory), a three-button zoom stack, the attribution chip, two action pills, the tray and the tab bar. I count 10 floating objects besides the pins, with the zoom stack as one. Board C has five (title, guest chip, bell, tray, tab bar). | F6 (remove one thing). I7. Board C panel 1 ("map dominance", `HANDOFF.md` line 18). | Merge the two chips into one dark chip row under the title, same style. Shrink the attribution to plain 11 px text in the map corner with no chip. Keep zoom (V4 needs a tap alternative) but as one 48 px column aligned with the Map/List switch. | Medium |
| H10 | "Continue your collection" is followed by a small orange chevron, and "All 1" sits at the far right underlined. Two links in one heading row, neither looking like a button. | V1 (looks interactive must be interactive, and the reverse). F5 (arrows on links). | One heading, not a link. One "See all" text button at the right, 48 px hit area. | Low |
| H11 | Widow in the invitation: "Fictional, no camera / needed." | V7. | `text-wrap: pretty`, or shorten the line (see H2). | Low |

**Is "this is a game I can play" apparent within three seconds?** On first run (`02`): **no.** It reads as a neighbourhood cat map with alerts. The only game cue is the word "Collection" in the tab bar. On return (`20`): partly, because a card appears, but it is too small to read. H1 and H2 are the fix.

### 2.2 Scan (`03-scan-is-this.png`, `04-scan-save-sighting.png`, `22-scan-start.png`) against C panel 2 and B panel 2

| ID | What is wrong | Violates | Fix | Sev. |
|---|---|---|---|---|
| S1 | **The query photo is small and boxed.** In `03` it is about 358×270 px (est.) with 16 px side margins and rounded corners. In board C it runs edge to edge and takes about 47% of the screen height. | Board C panel 2 ("portrait scale", `HANDOFF.md` line 18). | Full-bleed photo, no side margin, no radius, 390×360 px at this size (4:3.7), brackets inset 24 px. Move the "Scripted sample" chip onto the photo's top edge as an overlay. | Medium |
| S2 | **The "reference" thumbnail is the same picture as the query.** The 64 px thumb beside "Is this Ginger?" is the same photo and crop as the big one, so there is nothing to compare. | Board B panel 2 (query above, distinct candidate views below). `HANDOFF.md` line 10: "selectable reference views". | Show the candidate's profile photo (a different frame of the cat) at 88×88 px with a gold rim and the label "Ginger's profile photo". If the sample only has one photo of Ginger, say so in the label and drop the thumb. | Medium |
| S3 | **The disclaimer paragraph sits between the question and the answer.** Three lines of body text push the button down and repeat what the chip already says. | F8 (one job per text). I7. | Keep the chip. Cut the paragraph to one line under the buttons: "A scripted sample. No matching ran." | Medium |
| S4 | **`04` drops the photo and leaves the bottom 45% of the screen empty** (about 340 px est. of bare petrol). The step feels like a different, unfinished page. | I7 (rhythm, dead space). V6. Board C keeps the photo above the decision panel. | Keep the same full-bleed photo in the same position as `03`. Swap only the panel content ("Save a sighting of Ginger?"). The step then reads as continuous and the dead space is gone. | Medium |
| S5 | No back control on Scan. `05`, `07` and `17` have a back arrow, `03`, `04` and `06` do not. Board C has a back chevron on every non-Home screen. | I3 (consistency). Board C panels 2 to 4. | One header component: back chevron left (48 px target), title centred, optional right slot. | Low |
| S6 | In `22` the sample photos, the quickest route for a judge, are below the fold and cut by the tab bar. The empty viewfinder panel takes about 265 px (est.). | V6 (every screen offers a next step). | Shrink the placeholder to 180 px. Put "Try a sample" directly under the two buttons, with the thumbnails fully above the tab bar at 844 px height. | Medium |
| S7 | "Discard and start over" in `03` is a small × with text, lower contrast than everything else, and sits 24 px from the panel. | V1 (target size cannot be confirmed from the picture). | Make it a 48 px tall text button aligned to the panel's left padding. | Low |

What holds: confirming identity ("Yes, this is Ginger") is a separate step from saving the sighting (`04`), as `HANDOFF.md` requires, and the scripted sample is labelled as not a recognition result.

### 2.3 Collection (`06-collection-met.png`, `19-collection-friend.png`) against C panel 3

| ID | What is wrong | Violates | Fix | Sev. |
|---|---|---|---|---|
| C1 | **The cat's face is cut off by the frame.** In `05`, `06`, `10`, `13` and `18` Ginger's head touches the left edge of the arch and the ear is cropped. A landscape photo is centre-cropped into a 3:4 portrait frame (from source: `aspect-[3/4]`). The lower third of the photo is blurred floor. In `01` the lower 40% of the arch is empty floor. | Board C panel 3: the whole cat sits inside the arch with air on both sides. Owner: "photographic treatment". | Store a focal point with each photo and set `object-position` from it (for this photo roughly 28% 45%, to be tuned by eye). Rule: the face is at least 24 px inside the frame. A cropped tail is acceptable, a cropped face is not. | **High** |
| C2 | **Collection does not look like a collection.** With one cat, `06` is the same picture as the reveal in `05`: one big card and one button. There are no other cards to choose, and the stage is a small floating word ("Met", about 15 px est.) under the card. | Board C panel 3: a hero card, two smaller selectable cards beneath, a botanical background. `HANDOFF.md` line 11: "Let users change selection". | Under the hero card add the same small-card row as H1 (collected cards first, then "Say hello" photo tiles for cats on the map). Print the stage on the card itself (see P3) and delete the floating word. | **High** |
| C3 | **Flat background.** Board C frames the card with dark leaf sprays in the left and right margins. The app has bare petrol. | Board C panels 3 and 4. Owner: "composition and overall production quality". | Two SVG leaf sprays, petrol-700 on petrol-900 (about 1.3:1, decorative), anchored to the left and right edges behind the card, each about 90 px wide. Reuse the existing botanical art. | Medium |
| C4 | The hero card is about 300×445 px (est.). Board C's is shorter and wider (about 310×355 px est. at 390), which leaves room for the second row and the button without scrolling. Here "All cats in Yishun" starts under the fold and collides with the tab bar. | Board C panel 3. I7. | With C1 fixed the card can be 4:5. That frees about 70 px for the small-card row above the button. | Medium |
| C5 | Scrolling text runs straight into the tab bar and behind the raised Scan button with no fade (`05`, `06`, `17`, `19`, `22`). Half a line is visible on each side of the button. | V2. | A 24 px petrol gradient above the bar, and bottom padding so the last line can always scroll clear. | Low |

### 2.4 Reveals and the card progression (`05`, `10`, `13`, `16`, `17`, `18`) against C panels 3 and 4

**Are the three stages distinct?** Yes. Met is an ivory frame with an ivory plate. Helping Hand is a gold frame on petrol with a dark plate and hibiscus. Neighbourhood Friend adds a vector scene. A viewer can tell them apart.

**Are they increasingly rich?** Only on paper. In practice stage 2 is stage 1 with the colours swapped and clip-art flowers added, and stage 3 makes the cat **smaller**. **How far from the reference card?** Far. The board's Helping Hand card has a thick bevelled gold frame with an ornate base, a light glow, a name ribbon with laurels and a fan ornament, and a photograph that fills the arch. The app's card has two thin gold lines, flat two-tone flowers, and a name on a plain band.

| ID | What is wrong | Violates | Fix | Sev. |
|---|---|---|---|---|
| P1 | **The gold frame is two hairlines.** About 3 px and 1 px (est.), flat colour, no depth. It reads as an outline, not as a frame worth earning. | Board C panel 4. F6 (spend the boldness here). V8 (layered depth). | Three SVG strokes on the same arch path: outer 7 px with a vertical gradient from `#f6d58a` to `#b8861f` (the app's gold-deep token), a 1.5 px ivory highlight at 60% just inside it, then a 2 px petrol-950 gap and a 1.5 px gold inner line. Add a shaped base: a 28 px tall gold plinth with a centre fan ornament, as in the board. All vector, no images. | **High** |
| P2 | **Stage 3 shrinks the photo and breaks the palette.** In `16` and `17` the photo window is about 210×170 px (est.) against about 300×330 px in stage 2. The largest colour on the card is now sky blue, with lime green and salmon, none of which is in the palette. The photo looks pasted on clip art. | Owner: "photographic treatment", "colour". `HANDOFF.md` line 12: "a complete original scene". I5. Board C panel 4 (the cat is still the largest thing). | Keep the photo at stage 2 size. Move the scene into the arch crown (top 28%) and the foreground: a block skyline in petrol-500 and ivory-200 against a dusk gradient from `#2f6b63` to `#f3e6c4`, a gold sun, and foliage and hibiscus overlapping the photo's bottom edge by 16 to 24 px so the photo sits inside the scene. Palette limited to petrol, ivory, gold, tangerine and the two map greens. | **High** |
| P3 | **The stage is not printed on the card.** The only word on every card besides the name is "MET", even on the Helping Hand and Neighbourhood Friend cards. The stage lives in a page title outside the card. | Board B (encounter stamps). I3. | Add a stage line under the name in the plate: Fredoka 600, 12 px, gold, letter-spacing 0.04em ("Helping Hand", "Neighbourhood Friend"). And add one stamp per earned stage in the B style, overlapping: "MET 25 DEC", "HELPED", "FRIEND". These mark stages, not repeated sightings or feeds. | Medium |
| P4 | **Two titles of equal weight on the reveal.** `10`, `13` and `16` show "Help Ginger" and directly under it "Helping Hand" or "Neighbourhood Friend", same face, same size (about 28 px est.), same colour, about 20 px apart. | Board C panel 4 (one title). I3 (roles distinguishable). | On reveal screens the header title is the stage name only. Remove "Help Ginger" there. | **High** |
| P5 | **"Neighbourhood Friend" wraps to two lines** as a title in `16` and `17`, with the back arrow aligned to the first line. | I2 (balanced headings, fix overflow). Board C (single-line titles). | Title at 24 px with `text-wrap: balance`, or keep the header as "Ginger" and let the card carry the stage (P3). Centre the back arrow on the title block. | Medium |
| P6 | **The second reveal reveals nothing.** `13` is the same Helping Hand card as `10`, under the same title. A judge sees the same screen twice. | F7 (one orchestrated moment, not a repeat). | On story day 2 show a compact confirmation (card at 60% size with the new "HELPED" stamp landing), not the full reveal layout. Keep the full reveal for the two stage changes. | Medium |
| P7 | Met card details: one wheat sprig at the bottom left only (the board has laurels both sides). A gold hairline pokes out past the inner frame at the photo and plate boundary (visible at the left in `05`, both sides in `10`). The stamp overhangs the frame and, in `16`, covers a flower. | V5 (alignment). Board C panel 3. | Mirror the sprig. Clip the divider to the inner frame path. Move the stamp fully inside the frame, tilted 8 degrees, overlapping the plate's top edge. | Low |
| P8 | Flowers sit 20 to 24 px (est.) from a six-letter name. A longer name will run into them. | V6 (long content). | Reserve 18% of the plate width each side for ornament, and scale the name down to a 20 px floor before truncating. | Low |
| P9 | **The stage comparison is a toggle, one card at a time** (`18`). The third chip wraps onto its own row. The viewer has to remember the previous card to see what changed. | Board B (side-by-side comparison). I10 ("memory bridge"). `HANDOFF.md` line 12. | Three small cards side by side, each about 108×144 px, stage name under each in 13 px, tap to enlarge. The whole progression is then visible in one look. | Medium |

### 2.5 Task and review screens (`07`, `08`, `09`, `11`, `12`, `14`, `15`)

| ID | What is wrong | Violates | Fix | Sev. |
|---|---|---|---|---|
| T1 | **Four header layers before any content** in `07`: "Help Ginger", a chip, two centred metadata strings with middle dots wrapping over two lines, then a two-line centred heading. "Fictional" appears three times in the first 300 px. | F5 (middle-dot metadata). F8 (one job per text). I7. | One header: back, "Help Ginger", and "1 of 3" at the right. One chip: "Fictional demo". Delete "Story day 1 · simulated" and the paragraph's opening "Fictional demo." | Medium |
| T2 | **A stack of identical outlined cards** ("Profile now", "Requested correction", "Observation 1", "Observation 2"), each with a peach label, body and a grey attribution. No photo of Ginger anywhere on a screen about Ginger's markings. | I8 (identical card stacks). I5: the peach labels spend the action colour's family on decoration. Owner: "photographic treatment". | Label colour: mist (`#b7cbc0`), not peach. Group "Profile now" and "Requested correction" in one panel with a divider. Show the two observations as speech notes with a 32 px initial disc. Put Ginger's photo (72 px, gold rim) beside the heading. | Medium |
| T3 | **Unselected radios are solid white discs** (`08`), which read as "on". The tried option keeps an orange ring and dot. | V9: the root is `color-scheme: light` (from source, `globals.css` line 115) on a petrol page, so native controls draw light. I6 (controls 3:1). | Set `color-scheme: dark` for petrol screens, or draw the radio: a 24 px ring, 2 px ivory, with a tangerine dot when selected. | Medium |
| T4 | Whole answer paragraphs are bold (`09`, `12`, `15`: four to six lines of bold body). | I3 (weight is a role, not a default). | Bold only the verdict ("Yes."). Rest at regular weight. | Low |
| T5 | The review screens leave 150 to 250 px (est.) empty under the button, while the header repeats "Help Ginger" over "Checked" at the same size. | P4, I7. | Same header fix as P4. Use the free space for the card thumbnail that is about to change, so "See what changed" has a subject. | Low |
| T6 | The wrong-answer box (`08`) opens "Not that one. Not quite." and its icon is salmon pink, a colour used nowhere else in the screenshots. | F8. I5. | One opening ("Not quite."). The salmon appears to be the app's on-petrol urgent token (`#ff9a8b` in the source); that is acceptable for errors, but then use it for the box border too so it reads as a system colour, not a stray. | Low |
| T7 | Task cards use about 14 px radius, the review card about 20 px (both est.). The card radius token is 20 px (from source). | V8. I3. | One panel radius (20 px) and one inner radius (12 px). | Low |

### 2.6 Other screens

| ID | Screen | What is wrong | Violates | Fix | Sev. |
|---|---|---|---|---|---|
| O1 | `23-profile.png` | **The only light screen in the walk.** A full ivory sheet with dark left-aligned text, no centred display title, no chip in the app's style. It looks like a help page from another product. It opens with three near-identical lines: "Yishun · Demo data", "Guest", "Guest demo". | `HANDOFF.md` line 5: keep C's petrol, ivory and tangerine consistent across the product. I3. | Petrol page, centred "Profile" title like the other tabs, an ivory identity card (person icon in a gold ring, "Guest", "Fictional demo" chip), then "How Ranew helps" as four rows on petrol with mist body text. | **High** |
| O2 | `21-community.png` | No photograph at all on the Community screen. Two rows use a rounded-square icon tile. "Recent care" rows are middle-dot strings ("Ginger · Seen · Guest"). | README tell (icon tile). F5. Owner: "photographic treatment". | Recent care rows: 40 px round cat photo with a gold rim, "Ginger was seen" in ivory 16 px, "Guest, today 4:48 am" in mist 14 px. Drop the icon tiles and use plain rows with chevrons. | Medium |
| O3 | `21-community.png` | "2 by fictional neighbours, 3 by you" is a per-person tally. It is close to the comparison the product says it avoids. | Constraint: no leaderboards. | "All 5 requests are done." without the split. | Low |
| O4 | `01-login.png` | The entry photo sits in the **gold** arch, the same frame that later means "Helping Hand". The wordmark is about 20 px tall (est.). "Welcome!" is the biggest text and says nothing. | I5 (gold should mean one thing). F1, F3. | Use the ivory Met frame here. Make "Meet the cats of Yishun" the headline (Fredoka 700, 32 px, balanced over two lines) and delete "Welcome!". Wordmark at 28 px. | Medium |
| O5 | All | The tab bar labels use the display face at about 13 px (est.) and look tight ("Collection", "Community"). The header has no right-hand element, where the board has a bell. | Board C. | Tab labels Fredoka 500, 12 px, letter-spacing 0.01em. Do not add a bell unless it does something. | Low |

## 3. Cross-cutting assessment

### 3.1 Visual hierarchy

- The reveal screens have two equal titles (P4). The task screens have four header layers (T1). Home has 10 floating objects (H9).
- On Home, three things compete to be primary: the raised Scan button, the red "Needs help 2" pill and the invitation. The board has one: the tray.
- The stage of a card, the main status in the game, is the smallest text on the Collection screen (C2).

### 3.2 Typography

- From source: display is Fredoka Variable; body is the system stack (`system-ui`, Segoe UI and so on). Fredoka matches the board's rounded display type.
- **Buttons, chips and body are in the system face**, so on this Windows capture the most-tapped words ("Play as guest", "Yes, this is Ginger", "Confirm sighting") are Segoe UI Bold. In board C the button and tab labels are in the same rounded face as the titles. This is the main reason the app looks less "game" than the board. Violates F2 and board C.
- No visible scale. Estimated sizes in use: 44, 40, 30, 28, 26, 24, 20, 18, 16, 15, 14, 13, 11 px. Titles of the same role differ between screens ("Scan" about 30 px, "Help Ginger" about 28 px, "Collection" about 30 px, "Neighbourhood Friend" wrapping at about 28 px). Violates I2 and I3.
- Wrapping and orphans: `07` ("A correction for Ginger's / profile"), `16` and `17` ("Neighbourhood / Friend"), `02` ("needed."), `21` ("how / long"). Violates I2 and V7.
- Line length is acceptable: body runs about 38 to 44 characters per line (est.) at 390 px, slightly under the 45 to 75 guideline, which is normal on a phone.
- Fix: a six-step scale (40, 28, 22, 18, 16, 13 px) with named roles; buttons, chips, name plates and tab labels in Fredoka 600; `text-wrap: balance` on all headings.

### 3.3 Colour discipline

Palette from source: petrol `#0d2b2b`, panel `#14403d`, ivory `#fdf6e4`, tangerine `#e8630a`, gold `#e9b44c`. Where the screens drift from petrol, ivory, tangerine and gold:

| Drift | Where | Verdict |
|---|---|---|
| Thick red rings and badges | `02`, `20` | Allowed by the handoff, but overweight (H5). |
| Peach label text | `07`, `08`, `14` | Dilutes tangerine (T2). Use mist. |
| Salmon pink error icon | `08` | A system colour used once (T6). |
| Sky blue, lime, salmon in the stage 3 scene | `16`, `17`, `19`, `20` | Off-palette and the largest area on the card (P2). |
| Pale lime and cream map | `02`, `20` | Not tied to the petrol world (H3). |
| Full ivory page | `23` | Wrong canvas (O1). |
| Gold used for "fictional" chips, for frames and for progress discs | most screens | Three meanings for gold. Keep gold for frames and rims. Draw the "fictional" chips in mist outline. |

Contrast: I measured nothing on screen. Computed from the source tokens: white on tangerine `#e8630a` is 3.4:1 (the source comment says the same), so every tangerine button depends on its label being "large text" (bold and at least 18.66 px). From the screenshots the labels look about 17 to 18 px (est.), which is on the line. Petrol-950 `#071d1e` on the same tangerine computes to about 5.2:1. Either confirm the computed label size on every tangerine button, or accept ivory labels only at 19 px bold and up.

### 3.4 Photographic treatment

- Faces cropped by the frame (C1). This is the single most visible quality problem and the cheapest to fix.
- One photograph of Ginger is used for the entry screen, the pin, the invitation, the scan query, the scan "reference" thumb and all three cards. The board varies the framing between panels. If the team has other photos of the same cat, use a second one for the pin and the reference thumb.
- Frames: ivory and gold arches are consistent in shape. Line weights are too light (P1). The arch on `01` uses the wrong stage's frame (O4).
- The Scan photo is boxed where the board is full-bleed (S1).

### 3.5 Composition and density

- Dead space: `04` (bottom 45%), `09`, `12` (150 to 250 px under the button), `20` (70% of the tray).
- Cramped: the header stack of `07`; the chip rows of `18`; the top-left corner of Home.
- Radii in one flow: about 14, 20 and 22 px plus full pills (all est.). Borders: 1 px mint outlines on panels, 2 px on options, gold hairlines on chips. Pick one panel radius, one inner radius and one border weight (T7).
- Outlined dark panels on a dark page are the default look of generated UI. The board's panels are a lighter petrol with a soft shadow and almost no outline.

### 3.6 Production polish

- Stray divider ends and an overhanging stamp on the cards (P7). Half-hidden count badge (H6). Pin under chrome (H7). Clipped name in the tray card (H1).
- Icons: outline icons are consistent in stroke across the tab bar, pills and review screens. No emoji as icons were seen. The "×" before "Discard and start over" may be a text glyph; check it is an SVG (I9).
- Shadows: the source defines a two-layer float shadow token, and the pills on the map appear to use it. The cards on petrol show no visible shadow, so the Met card looks stuck to the page. Give the hero card the same two-layer shadow.
- From source, not visible in the screenshots: `themeColor` is `#fffaf2` and the root is `color-scheme: light` while the app canvas is `#0d2b2b`. On a phone the browser bar will be cream above a petrol app, and native controls draw light (T3). Violates V9.
- Empty states seen: the empty viewfinder (`22`) is fine. The tray with one card (`20`) is not designed.

### 3.7 The map: distance from the reference and the cheapest ways to close it

The boards show a painted isometric scene. The builders must keep a real interactive map from OpenStreetMap geometry with hand-authored SVG decoration, so the target is the board's **feel** (deep greens, few broad paths, recognisable landmarks, strong water), not its technique. Ordered by gain per unit of effort:

1. **Recolour (an hour of token work).** Ground from pale lime to a mid green (about `#7db85e`), parks deeper (about `#4e9a4e`), roads warm ivory (`#f6ebd0`) with a 1 px tan casing, water as it is with a 2 px pale shoreline stroke. The map then sits in the same tonal family as the petrol chrome.
2. **Reduce the noise.** At the default zoom hide residential and service roads and any building footprint below a small on-screen area. Show them only when zoomed in. This alone moves the map from "street plan" to "place".
3. **Fake height with a second polygon.** Draw each remaining footprint twice: the base in a darker cream, and the same shape shifted up 4 px in ivory. It is still the real footprint, it costs one extra polygon each, and it gives the block-on-the-ground look of the board without painted art.
4. **Bigger, fewer landmark sprites.** The existing block and pavilion sprites are about 28 px (est.) and vanish in the texture. Use 8 to 10 at 48 to 64 px (block cluster, pavilion, playground, pond bridge), placed at area centres, never numbered, never under a pin (H8).
5. **Tree clumps, not dots.** Replace uniform circles with three canopy sizes and two greens, each with a darker base ellipse, clumped densely in parks and sparse elsewhere.
6. **Petrol vignette on all four edges** (petrol-950 at 30% fading over 80 px), so the title, the chips and the tray sit on the map without separate scrims.
7. **Area discs under pins** (H8) and a soft ground shadow under each pin tip.
8. **Remove road names** (H4).

Pins and labels: the photo pins are about 76 px across (est.), against about 80 px in board C at the same scale, with ivory name plates in bold rounded type of about 15 px (est.). This is the closest match to the board on Home. The gaps are the red weight (H5), the cluster pin (H6) and the edge clipping (H7).

### 3.8 What looks like generic AI-made UI

Taken from the anti-patterns in the three sources:

- Stacks of identical rounded panels with a thin light outline on a dark page (`07`, `09`, `04`, `21`). I8, F5.
- Middle-dot metadata strings everywhere: "Guest · fictional demo", "Profile correction · task 1 of 3", "Story day 1 · simulated", "Ginger · Seen · Guest", "Yishun · Demo data". F5. ("Last seen · Approximate areas" is the owner's own wording and is exempt.)
- Small coloured eyebrow labels on every task card. F5, I8.
- Rounded-square icon tiles on list rows (`21`). README tell.
- Chevrons and arrows after links and on a bare arrow button (`02`, `20`, `21`). F5.
- The system sans for every button and paragraph. README tell ("one sans for everything"), F2.
- Flat two-tone vector flowers, sun and clouds in stock-illustration colours (`16`). I9 allows crisp vector, but these are not in the product's palette and read as stock.
- A centred title, a chip, a card and one button as the layout of almost every screen.
- A profile page that is a list of headings and paragraphs (`23`).

## 4. Top 12 changes, ordered by visual impact per unit of effort

| # | Change | Screens | Motivated by | Effort |
|---|---|---|---|---|
| 1 | **Stop cropping the cat's face.** Store a focal point per photo and set `object-position` from it; face at least 24 px inside every frame. | `01`, `05`, `06`, `10`, `13`, `18` | Board C panel 3. Owner: "photographic treatment". | Small |
| 2 | **One title per screen, and no wrapped titles.** On reveals show the stage name only. Titles at 24 to 28 px with `text-wrap: balance`. One shared header (back, title, right slot). | `09`, `10`, `12`, `13`, `15`, `16`, `17`, and `03`, `04`, `06` for the back control | impeccable `craft-floor.md` and `typeset.md` (balanced headings, roles distinguishable). Board C panel 4. | Small |
| 3 | **Rebuild the Home tray.** Purpose-built 104×136 px small cards with readable ivory plates; fill the row with "Say hello" photo tiles; use the same tray for the first-run "Meet Ginger" invitation with a labelled tangerine button. | `02`, `20` | Board C panel 1. frontend-design `SKILL.md` (open with the most characteristic element; empty states invite action). | Medium |
| 4 | **Make Profile a petrol screen, and fix the browser colours.** Petrol canvas, centred title, ivory identity card. Set `theme-color` to `#0d2b2b` and `color-scheme: dark` on petrol screens. | `23`, and `08` (radios) | `HANDOFF.md` line 5. Vercel `README.md`, Design (`color-scheme`, `theme-color`). | Small |
| 5 | **Buttons, chips, plates and tab labels in Fredoka 600; a six-step type scale.** | All | Board C (rounded labels). frontend-design `SKILL.md` (typography carries the personality; deliberate families and scale). | Small |
| 6 | **Map colour and noise pass.** Deeper greens, ivory roads with casing, hide minor roads and small footprints at the default zoom, petrol edge vignette, remove road names. | `02`, `20` | Boards C and A panel 1. `HANDOFF.md` line 9. impeccable `layout.md` (squint test). | Medium |
| 7 | **A real gold frame.** Three-stroke gradient frame with a highlight and a shaped base for Helping Hand; symmetric laurels and a soft two-layer shadow for Met; stage name printed on the plate. | `05`, `06`, `10`, `13`, `16`, `17`, `19` | Board C panels 3 and 4. frontend-design `SKILL.md` (spend boldness in one place). Vercel `README.md` (layered shadows). | Medium |
| 8 | **Recompose stage 3.** Photo stays at stage 2 size; scene moves to the arch crown and foreground in palette colours; foliage overlaps the photo edge. | `16`, `17`, `19`, `20` | Board C panel 4. impeccable `colorize.md` (every colour has a role; the palette stays recognisably this product). | Medium |
| 9 | **Show the three stages side by side.** Three 108×144 px cards in a row with names, tap to enlarge. | `18` | Board B (side-by-side comparison). impeccable `critique-rubric.md` ("memory bridge"). | Small |
| 10 | **Scan: full-bleed photo that stays for both steps; a real reference thumb; one-line disclaimer; samples above the fold.** | `03`, `04`, `22` | Board C panel 2, board B panel 2. `HANDOFF.md` line 10. impeccable `layout.md` (dead space, rhythm). | Small to medium |
| 11 | **Colour and density clean-up on the task flow and Home.** Mist labels in place of peach; drawn radios; bold only the verdict; one chip and "1 of 3" instead of three metadata strings; thin red outline and badge on pins instead of thick red rings; merge the two Home chips. | `07`, `08`, `09`, `12`, `14`, `15`, `02`, `20` | impeccable `colorize.md` (the action colour is not decoration). frontend-design `SKILL.md` (middle-dot strings, one job per text). `HANDOFF.md` line 9 (A's red). | Small |
| 12 | **Map character pass and pin fixes.** Two-polygon building height, 8 to 10 landmark sprites at 48 to 64 px, tree clumps, area discs under pins, no sprite within 40 px of a pin, fit padding so no pin starts under chrome, a readable cluster pin. | `02`, `20` | Boards C and A panel 1. Constraint: broad areas only. Vercel `README.md` (deliberate alignment; design sparse and dense states). | Medium to large |

Also worth doing, outside the twelve: the Collection row and leaf-spray background (C2, C3; mostly free once item 3 exists), photos in Community (O2), the compact second reveal (P6), and the ivory frame and a real headline on the entry screen (O4).

### One concrete change that each source specifically motivates

- **`pbakaus/impeccable`:** item 2 (balanced, single, non-wrapping titles: `craft-floor.md` "Type" and `typeset.md` "Line breaks") and item 9 (`critique-rubric.md`, the "memory bridge" violation). Also item 11's mist labels (`colorize.md`: do not spend the primary action's colour on decoration).
- **`anthropics/skills` `frontend-design`:** item 3 (open Home with the collectible card, the product's most characteristic element; treat the near-empty tray as an invitation) and item 5 (deliberate type families). Also the removal of middle-dot strings in item 11.
- **`vercel-labs/web-interface-guidelines`:** item 4 (`color-scheme: dark` and a matching `theme-color`, which also fixes the white radios in `08`). Also the layered shadow in item 7 and the widow fixes (H11).

## 5. Four verdicts

**1. As a designer.** The structure follows board C: map with photo pins, a raised Scan button, arch cards, petrol with tangerine actions. The finish does not. The three things the owner named first, photographic treatment, character progression and production quality, are where it is weakest: the cat's face is cropped on every card, the earned frame is two hairlines, and the final stage makes the cat smaller on stock-coloured clip art. Around those, the screens are assembled from the same outlined panel, in the system font, with a new title size on most pages. I would not sign this off against the boards. Items 1 to 5 are a day or two of work and would change that answer for most screens. The cards and the map need real illustration time.

**2. As a hackathon judge with 60 seconds.** I see a cat map with red warning pins and think it is a welfare-monitoring tool. I tap the arrow, confirm a cat, and get a card. That moment works. Then I read three screens of text about a tail description, and the reward is the same card with flowers. The second reward is the identical screen again. I would remember "cat map with a card", not "a game", and I would not have noticed the care-coordination idea because it is delivered as paragraphs. The honest labelling of everything as fictional is clear, perhaps too clear: the word appears on nearly every screen, several times.

**3. As an engineer worried about maintainability and accessibility.** Good signs in the source: named colour tokens with contrast notes, a shared nav height, a global reduced-motion rule, 16 px form text. Risks I can see: the root is `color-scheme: light` and `themeColor` is cream on a petrol app, which produces white native radios; white on the tangerine button is 3.4:1 and only passes as large bold text, which nothing enforces; the palette file carries about 45 colour tokens, many of them aliases, for a five-colour design; type sizes are set ad hoc per screen; the full card is being reused at thumbnail size, where it fails, instead of having a small variant; and road labels are 11 px. Not verifiable from screenshots: focus order, focus visibility under the tab bar, target sizes, zoom to 200%, screen reader names. Those need a real audit before any accessibility claim is made.

**4. As a first-time caretaker who is not technical.** The first screen is friendly and I know to press the orange button. The map shows cats' faces, which I like, but I do not know what the red circles mean or what happens if I press "Needs help". The quiz about tail rings has a lot of reading, in small pale writing, and tells me four times it is not real, so I am not sure why I am doing it. I can always find the orange button, which helps. The Profile page looks like a different app. Nothing told me in plain words, early, "this helps neighbours not feed the same cat twice". That sentence is on the Profile page, the last place I looked. This is one reviewer imagining that person: **human usability unverified.**

## 6. Blind check: what each screen appears to be for, from the picture alone

| File | What it seems to be for | Main action | Clear? |
|---|---|---|---|
| `01-login.png` | Welcome screen for a cat app in Yishun | "Play as guest" | Yes |
| `02-home-invite.png` | A map of where neighbourhood cats are, with alerts | Probably the arrow on "Meet Ginger", but Scan and "Needs help" compete | **Unclear which action is primary** |
| `03-scan-is-this.png` | Confirm which cat is in a photo | "Yes, this is Ginger" | Yes |
| `04-scan-save-sighting.png` | Save a sighting of the cat | "Confirm sighting" | Yes, but it looks half-loaded |
| `05-met-reveal.png` | A reward: you got Ginger's card | "Help Ginger" | Yes |
| `06-collection-met.png` | Looks like the same reward screen; titled Collection | "Help Ginger" | **Unclear that it is a collection** |
| `07-task1.png` | A reading task about correcting a cat's description | None visible without scrolling | **Unclear** |
| `08-task1-wrong-answer.png` | Multiple choice with a "not quite" message | "Send my answer" | Yes, though the unselected options look selected |
| `09-task1-simulated-review.png` | Your answer was checked and accepted | "See what changed" | Yes |
| `10-task1-reveal-helping.png` | The card was upgraded | "View card" | Yes, but two titles |
| `11-task2.png` | Same picture as `07` | None visible | **Unclear, and it does not show task 2** |
| `12-task2-simulated-review.png` | Your answer was checked and accepted | "See what changed" | Yes |
| `13-task2-reveal-helping.png` | The card was upgraded, but it looks the same as `10` | "View card" | **Unclear what changed** |
| `14-task3.png` | A feeding coordination question (it says task 2 of 3) | Choose a reply | Yes, but the file name does not match the content |
| `15-task3-simulated-review.png` | Your answer was checked and accepted | "See what changed" | Yes |
| `16-task3-reveal-friend.png` | The card is complete | "View card" | Yes |
| `17-card-complete.png` | A detail page for a finished card | None visible | **Unclear what to do next** |
| `18-card-compare-earlier.png` | See earlier versions of the card | Tap the stage chips | Mostly |
| `19-collection-friend.png` | Collection showing one finished card | "View Ginger's card" | Yes |
| `20-home-continue.png` | The cat map with a "your collection" panel | Unclear: the heading, the tiny card and "All 1" all look tappable | **Unclear** |
| `21-community.png` | A shared weekly goal and recent activity | The "Help a cat from your collection" link | Mostly; the action is weak |
| `22-scan-start.png` | Take or choose a photo of a cat | "Scan a photo" | Yes |
| `23-profile.png` | An about or help page | None | **Unclear, and it looks like a different app** |

Flagged as unclear: `02`, `06`, `07`, `11`, `13`, `17`, `20`, `23`.

## 7. Summary of High-severity defects

| ID | Defect | Screens |
|---|---|---|
| C1 | Cat's face cropped by the card frame | `01`, `05`, `06`, `10`, `13`, `18` |
| H1 | Home tray: one unreadable thumbnail in an empty panel | `20` |
| H2 | First-run Home shows no card; the game is not apparent | `02` |
| H3 | Map reads as a pastel street plan | `02`, `20` |
| H4 | Road names on the map | `02`, `20` |
| C2 | Collection is the reveal screen again; no selection row | `06`, `19` |
| P1 | Gold frame is two hairlines | `10`, `13`, `16`, `17`, `19` |
| P2 | Stage 3 shrinks the photo and leaves the palette | `16`, `17`, `19`, `20` |
| P4 | Two equal titles on reveal screens | `10`, `13`, `16` |
| O1 | Profile is a light page in a petrol product | `23` |

Human usability unverified. No builds, servers or tests were run for this review, and nothing was committed.
