# Critique of the current app, before the redesign

**Method and limits.** Single-reviewer design review following the checklists in `docs/design/skill-notes.md`
(impeccable critique method, frontend-design, web-design-guidelines), applied by hand. Evidence: the eighteen
390 x 844 captures in `docs/evidence/release/before/390/`, each opened and inspected, plus the source of Home,
the app layout, the nav, sign-in, shared components and `src/app/globals.css`. Each capture shows only the first
viewport, so anything lower on a page is judged from source and marked "(source)". No browser, server, detector
or automated accessibility tool was run for this review; DOM, accessibility-tree and network checks are still owed.

## Screens reviewed

| Capture | Route | Verdict in one line |
|---|---|---|
| `sign-in.png` | `/sign-in` | Works; wrong headline, no photo, a long demo block with several routes into the demo. |
| `today.png` | `/` | Weakest screen. A wall of text; one cat face, half under the nav. |
| `cats.png` | `/cats` | Best screen. Photos lead. Filter pills wrap; crops are background-led. |
| `cat-profile.png` | `/cats/[id]` | Strong portrait; edit tools come before care times; two stacked bottom bars. |
| `log-care.png` | `/cats/[id]/log` | Careful and safe, but a long form for a one-tap job. |
| `smart-log.png` | `/log` | Clear. Primary button shown disabled with no reason given. |
| `identify.png` | `/identify` | Clear and honest. Fine apart from shared issues. |
| `photos.png` | `/photos` | Fine. One photo per screen; zero like count shown. |
| `report.png` | `/report` | Calm and private, as it should be. Eight lines of notice before the first field. |
| `moderation.png` | `/moderation` | Usable. Five filter pills over two rows; up to three chips per report. |
| `me.png` | `/me` | Four identical cards, then a 200-word AI essay; sign-out is at the very bottom (source). |
| `add.png` | `/add` | A menu page that exists only to list four other pages. |
| `bio.png` | `/cats/[id]/bio` | Fine. Repeats "used in this bio" on every fact tile. |
| `merge.png` | `/moderation/merge` | Fine. |
| `my-reports.png` | `/me/reports` | Fine. Good empty state with a next step. |
| `new-cat.png` | `/cats/new` | Fine. Labelled, hinted, unknowns allowed. Input outlines too faint. |
| `share-photo.png` | `/photos/new` | Fine. Disabled "Continue" with no reason given. |
| `verification.png` | `/me/verification` | Fine. |

## What already works (keep it)

- Status is always text plus an icon, never colour alone (`src/components/status.tsx`).
- Buttons and inputs are 48 px high, inputs are 16 px, there is a skip link, a 3 px focus outline, safe-area padding and zoom is not blocked.
- Sign-in fields have correct `type`, `autocomplete` and labels. Cat filters live in the URL.
- Log care shows a plain review line before saving ("Fed · just now · saw Kopi"), warns about a recent feed without blocking, and reuses one request id so a double tap cannot create two logs.
- Report states who can read it before anything is typed. Photos are lazy-loaded with alt text and a drawn fallback.

## Findings

Severity: high = blocks or badly slows a core task, or a WCAG AA failure across many screens; medium = real friction or a clear guideline breach; low = polish.

| # | Sev | Screen, element | What is there | Guideline |
|---|---|---|---|---|
| 1 | High | `today.png`, summary card (`src/app/(app)/page.tsx` 44-66, `DailySummaryCard.tsx` 41-47) | The first 500 px are text: a headline, two bullet counts, a ranked list, then two small-print paragraphs about the language model and what a record is not. The same two cats are then listed again under "Needs attention". One fact is stated three times before a single action. | Say each thing once; no implementation vocabulary (impeccable distill, clarify; brief section 2) |
| 2 | High | All screens | Nothing says "this neighbourhood". There is no map; location is an all-caps line "WILLOW COURT (DEMO)". Cream wash, soft serif, white rounded shadow cards and a terracotta button could front any pet or notes product. | Specificity test (impeccable critique); default-look cluster (frontend-design) |
| 3 | High | Bottom nav (`src/components/Nav.tsx`), `add.png` | The raised centre "Add" opens a page of four cards. Identify is two taps from Cats, Photos and Me. Report is under Me, with a shortcut tile only on Home. | No screen between intent and result (impeccable rubric; web-design-guidelines navigation) |
| 4 | High | `log-care.png` (`LogCareForm.tsx`) | A sighting is one fact, yet the form shows five action tiles, five amount pills, a seen question, a time row, a note and a follow-up box. From Home it also needs a cat-picker page. | At most four options per decision; smart defaults (impeccable rubric, distill) |
| 5 | High | Inputs and selects on `sign-in.png`, `new-cat.png`, `smart-log.png`, `share-photo.png`, `merge.png`, `cats.png` search | Field outline is `#e7d3b3` on white: 1.46:1 (1.41:1 on the cream page). Placeholder text is cocoa at 70% on white: 3.18:1. The comment in `globals.css` says every pair meets AA; these two do not. Outdoors this will vanish. | 3:1 for control boundaries, 4.5:1 for placeholders (WCAG 1.4.11, 1.4.3; impeccable colour) |
| 6 | High | `cat-profile.png`, `log-care.png`, `report.png`, sticky bar above the nav | Two fixed bars stack: 156 px on the profile, about 180 px on Log care and Report, roughly a fifth of the screen. A thin strip of scrolled text shows between the bar and the nav (clipped glyph tops near y 768 in `log-care.png` and `report.png`). The offset is a hard-coded `4.75rem` that has to match the nav height by hand. | Fixed bars must not hide content or focus (web-design-guidelines focus; impeccable polish) |
| 7 | Med | `sign-in.png` | Headline is "Welcome back"; no photograph; the "Try the demo" block is a paragraph, three persona buttons and a "More demo roles" disclosure, one of which signs in as a moderator. A Unicode arrow serves as the icon. | One obvious next action; brief section 2 entry rules; no glyph icons (impeccable craft floor) |
| 8 | Med | `today.png`, `cats.png`, `cat-profile.png` | One idea has five names: "could use a neighbour's attention", "Needs attention", "Needs care", "Open follow-up", and the "OK" / "Not seen" filters. | One noun per concept (impeccable clarify) |
| 9 | Med | `cats.png`, `moderation.png`, `today.png` | Pills everywhere. Cat filters wrap to two rows with "OK 4" alone on the second; moderation has five filter pills and up to three chips per report; a Home cat row carries two chips. | Remove what does not carry hierarchy; brief section 3 on pills |
| 10 | Med | `me.png`, `add.png`; `Card` in `src/components/ui.tsx`; Home priority card (source) | Every block is the same white, rounded, shadowed card (80% white with a 2 px backdrop blur). Me and Add are stacks of identical icon-title-text cards. On Home a follow-up card sits inside the cat card. | No nested cards; no identical card grids; lists use separators (impeccable craft floor, distill) |
| 11 | Med | `globals.css` body, `.rule-dots`, `.rise`; nav | Two radial colour washes with `background-attachment: fixed`, a dotted rule under every section title, blur on every card and on the nav, and the same fade-and-rise on each Home cat card. All decoration, some of it costly to paint while scrolling. | Decoration must carry meaning; no repeated entrance effect (frontend-design, impeccable animate) |
| 12 | Med | Bottom nav active state | The active tab is an apricot pill on cream (1.16:1) and a text colour that differs from inactive by 1.47:1. Labels are 12 px. The bar is 95% opaque, and the raised button covers content: the "Verification requests" heading is cut by it in `moderation.png`. `aria-current` is set, so screen readers are fine. | Unmistakable active state; 3:1 for state indicators (impeccable rubric, colour) |
| 13 | Med | `cat-profile.png` | Directly under the portrait come "Rewrite bio" (sparkle icon) and "Edit details". Care times start at y 600 as four boxed tiles; "Last groomed" and "Last vet visit" are below the fold. "Open follow-up" gives no detail without scrolling. | Primary information and actions first; no statistic tiles; no sparkle icons (brief section 3) |
| 14 | Med | `smart-log.png`, `share-photo.png`, `report.png`, primary button | The main button is drawn disabled at 55% opacity (white on washed terracotta, 2.38:1). Only Report says why ("Describe what you observed to continue."). | Keep submit enabled and explain inline (web-design-guidelines forms) |
| 15 | Med | `report.png`, `log-care.png`, `cats.png` | Three different looks for "selected": ink fill (report type, filters, amounts), terracotta fill (care actions), sage or dusk fill (the seen yes/no pair, read from source). | Same action, same look (Nielsen consistency) |
| 16 | Med | `me.png`, "How Ranew uses AI" (`src/app/(app)/me/page.tsx` 41-50) | Five long bullets, including project history about a model that was tried and switched off. | Helper text answers the reader's question; no internal chatter (impeccable clarify) |
| 17 | Med | `cats.png`, `today.png` portraits | One centre crop for every size. Kopi's thumbnail is mostly window frame and curtain; Kaya's is mostly a plush toy and signage. At 80 px on Home the face is a few pixels. | Art-directed crops when the face would be lost (impeccable adapt) |
| 18 | Med | `today.png`, "Who to check first" (source) | The list first renders in one order, then silently re-orders when the model answers, under the reader's thumb. | Do not move content after paint; honest loading (impeccable clarify, polish) |
| 19 | Low | `today.png`, `cats.png`, `moderation.png`, `me.png`, `log-care.png` | All-caps eyebrow lines above headings ("WILLOW COURT (DEMO)", "LOGGING CARE FOR"). | No kickers above headings (impeccable craft floor; frontend-design) |
| 20 | Low | `today.png` | Middle dots used as bullets and separators; "Report concern" wraps to two lines so its icon sits higher than its neighbours; a purple "Fictional demo data" chip adds a fourth accent hue beside terracotta, apricot and cream. | No glyph bullets; accents stay rare (impeccable craft floor, colour) |
| 21 | Low | `cats.png`, `moderation.png` | "Fed Today 11:49 am" capitalises mid-phrase; "Sent Today 9:49 am · 4 h ago" gives the time twice. Home builds dates from hard-coded day and month arrays. | Consistent capitalisation; `Intl` for dates (web-design-guidelines) |
| 22 | Low | `photos.png` | The like button shows "0". "Flag for review" has the same weight on every photo. | Remove noise; hierarchy |
| 23 | Low | `globals.css` reduced-motion block | A blanket near-zero duration for every animation and transition. | Reduced motion should keep feedback, remove travel (impeccable audit) |
| 24 | Low, unverified | `sign-in.png`, `cats.png`, `me.png`, `add.png` | Content sits 10 to 25 px higher than the layout padding implies, and the top line is clipped. This may be a capture artefact or the page may really load slightly scrolled. Check in a browser. | - |

Not found: no blocked zoom, no removed focus outline on interactive controls, no unlabeled fields, no
colour-only status, no clickable `div`s in the files read. Identify, Report, Merge, Verification, My reports,
New cat and Share photo are sound; they need the shared fixes above, not a rethink.

**Heuristic scores (0 to 4, judged from captures and source, not from a live run):** status visibility 3,
real-world match 2, control and freedom 3, consistency 2, error prevention 3, recognition 3, efficiency 1,
minimalist design 1, error recovery 3, help 2. Total 23 of 40: acceptable, significant work needed. The two
1s are exactly what a map-first Home and a two-tap care sheet address.

## Taps needed today

Counted from the captures and the link targets in source. A tap is one press on an app control. Scrolling,
typing and the operating system's camera or file dialog are not counted. Not timed and not run in a browser.

| Task from Home | Taps | Path |
|---|---|---|
| (a) Identify a cat: see suggested matches | 3 | "Identify" tile, "Take a photo" (or "Choose a photo"), [camera], "Find possible matches". Via the nav it is 4 (Add, Identify a cat from a photo, Take a photo, Find). |
| (a) Identify a cat: confirm who it is | 6 | The 3 above, then "Yes, this is ...", "Don't save", "Continue". 7 if the photo is saved (adds the "I've checked this photo" tick). |
| (b) Log a sighting | 4 | "Log care" tile, pick the cat, "Seen", "Save". Only a cat listed under "Needs attention" for not being seen has a shortcut: scroll, "I saw ...", "Save" = 2. |
| (c) When was a given cat last fed | 1 to 2 | "Cats" tab shows "Fed ..." on each card (1 tap, plus scrolling past the first two cards). Who fed needs the profile (2 taps). Home itself shows it only for a cat flagged for no feed today. |

Reaching the Identify screen is 1 tap from Home but 2 from every other tab; the release target is 1 from any tab.

## Ten changes, in order of value

1. **Rebuild Home as the map.** Header "Yishun" with a Map / List control, a map taking at least half of 390 x 844, and a collapsed sheet reading from real data (for example "2 cats need a check"). Delete the summary card paragraphs and the model-source line; the ranked list moves into the expanded sheet and the List view.
2. **One bottom sheet per selected cat.** Portrait, name, broad zone, "Last seen ...", "Last fed ...", one reason line, then Feed / Sighting / Report as three labelled 48 px buttons, with Profile and More beneath. Feed opens the last feeding record and "Confirm fed"; Sighting opens time (now, editable) and broad area with "Save sighting". Two taps each. The existing full form stays under More.
3. **Change the nav to Map, Cats, Identify, Photos, Me.** Five equal, flat items on an opaque bar. Drop the raised button and take `/add` out of the main path (keep the route working). Active tab needs a 3:1 indicator such as an ink label with a filled icon.
4. **Portrait markers and a linked strip.** Real faces with a per-size focal point, a white ring plus a thin ink edge, selection shown by an ink ring and larger size, "needs help" shown by a small badge with an icon. Strip and map select each other. Every map action also exists in List.
5. **One vocabulary.** A single "Needs help" filter with a count, and observation lines such as "No feed logged today", "Last seen 4 days ago", "Check requested". Retire "Needs care", "Needs attention", "OK" and the reason chips; one plain reason line per cat.
6. **New tokens for colour and type.** Apply the roles and measured pairs below; control borders at 3:1 or better; secondary and placeholder text in a solid colour; one "selected" treatment; red only for attention.
7. **Flatten the surfaces.** Remove the default card (translucent white, blur, shadow), the body gradient, dotted rules and the rise animation. Lists become rows with separators. Elevation only on the sheet and floating map controls. No card inside a card.
8. **Rewrite the entry screen.** Wordmark, "Welcome!", one photograph, one short line. "Log in as caretaker" reveals the existing form; "Continue as guest" with a quiet "Demo" label beside it. Remove the persona list and any button that grants moderator rights.
9. **One fixed bottom layer at a time.** Sheet actions live in the sheet. On full-page forms the save bar replaces the tab bar, or both read one shared height variable, so nothing shows between them and focus is never covered.
10. **Reorder the profile and trim the words.** Portrait, name, one character line, last fed and last seen as plain rows, then the three care actions. Move "Rewrite bio" and "Edit details" under More and drop the sparkle icon. Cut "How Ranew uses AI" to four sentences as "How Ranew helps". Remove eyebrow lines. Format dates with `Intl` in Asia/Singapore and write "Fed today, 11:49 am".

## Visual identity recommendations

Contrast ratios are computed with the WCAG 2 relative-luminance formula. Body text needs 4.5:1; large text
(24 px, or 18.66 px bold) and interface parts need 3:1.

### Roles

| Colour | Role | Never |
|---|---|---|
| Paper `#FFFAF2` | Page, sheet, nav bar, all at full opacity | - |
| Ink `#302720` | All text and icons; the one "selected" fill; selected-marker ring; focus ring | - |
| Terracotta `#A43F20` | The single primary action per view; links on paper | Text on the map; anything meaning "attention" |
| Apricot `#FFD4AE` | Selection tint (active tab, chosen portrait in the strip) with ink text | Text colour; a control's only boundary |
| Park green `#C8DDBB`, water `#BBDDE4` | Map features only | Text colour; status meaning by themselves |
| Urgent `#B42318` | "Needs help" badge fill with white icon and count; error text on paper | Buttons; decoration |

### Measured pairs

| Foreground on background | Ratio | Result |
|---|---|---|
| Ink on paper / apricot / park green / water | 14.07 / 10.64 / 10.10 / 10.15 | Pass, all text |
| White on terracotta (primary button) | 6.34 | Pass |
| Terracotta on paper (links) | 6.10 | Pass |
| Terracotta on apricot | 4.62 | Pass, but only just. Use ink instead |
| **Terracotta on park green** | **4.39** | **Fails body text.** Large text and icons only |
| **Terracotta on water** | **4.40** | **Fails body text.** Large text and icons only |
| White on urgent (badge) | 6.57 | Pass |
| Urgent on paper (error text) | 6.33 | Pass |
| Urgent on apricot / park green / water | 4.78 / 4.54 / 4.56 | Pass by a hair. Do not set red text on tints or on the map; use the white-on-red badge |
| **Urgent against terracotta** | **1.04** | **Cannot be told apart** by lightness, and the hues are neighbours. Attention must carry an icon and words, and must never share a shape with the primary button |
| **Apricot / park green / water against paper** | **1.32 / 1.39 / 1.39** | **Fails 3:1 as a boundary.** A tinted control needs a border or an ink label |
| **White ring against park green / water / paper** | **1.45 / 1.44 / 1.04** | **Fails 3:1.** The white ring separates a face from the map only with a thin ink edge or soft shadow outside it |
| Ink ring against park green / water (selected marker) | 10.10 / 10.15 | Pass |
| Terracotta ring against park green / water | 4.39 / 4.40 | Passes 3:1, but weaker than ink. Use ink for selection |

Three derived colours are needed because the starting palette has no mid-tones:

- Secondary and placeholder text `#665347` (ink, lightened): 6.98 on paper, 7.26 on white, 5.28 on apricot, 5.02 on park green, 5.04 on water. Passes everywhere.
- Control border `#877262`: 4.38 on paper, 4.55 on white, 3.31 on apricot, 3.15 on park green, 3.16 on water. Passes 3:1 everywhere.
- Pressed primary `#8A3319`: white text at 8.18.

Rules that follow from the numbers: at most three accents on Home outside the map (one terracotta action, the
red badge, the apricot selection). No translucent surfaces over the map, since contrast would then depend on the
tile underneath; labels over the map sit on a solid paper pill. Focus ring is 3 px ink with a 2 px paper gap, so
it reads on paper, tints, photos and the terracotta button alike. Disabled primary actions are not faded; keep
them enabled and explain what is missing.

### Type

- **Heading face: Bricolage Grotesque**, SIL Open Font License 1.1, a single variable file with weight, width and
  optical-size axes, so it can be self-hosted the way the current fonts are and subset to Latin. Why: its slightly
  condensed, ink-trapped letterforms read like estate and wayfinding signage rather than a lifestyle brand, it
  is drawn to stay compact at heading sizes on a narrow screen, and its distinct letter shapes should keep the
  wordmark recognisable when small (check the rendered wordmark at 16 px). It also moves the app away from the cream-plus-soft-serif look flagged in finding 2.
  Use it for the wordmark, the "Yishun" header, cat names and sheet titles only, at weight 600 to 700. Confirm
  the licence file and axis ranges in the package at install time; the font files were not inspected for this review.
  If the team prefers continuity, the current Fraunces (also OFL, already self-hosted) is acceptable, at the cost of
  keeping the familiar look.
- **Body stack:** `system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif`.
  This removes the Figtree download and gives native rendering for Chinese, Malay and Tamil names.
- **Sizes:** 16 px body and inputs at 1.5 line height, 14 px for secondary lines and nothing smaller (the 12 px tab
  labels go to 14 px or lose weight elsewhere), 20 px sheet title, 24 to 28 px page heading at about 1.2. Tabular
  numerals for times and counts. Sentence case throughout.
