# Ranew • Yishun release checklist

Requirement → code → check → evidence, for the release brief ("Build, evaluate and release the map, recognition
and evolving album"). One command re-checks it:

```
npm run verify
```

That command runs the type check, lint, unit tests, database tests, photo and map asset checks, the recognition
gate check, a production build, the bundle scan, the browser tests in Chromium and WebKit, and finally
`scripts/check-checklist.ts`, which reads this file and fails if a row marked **Passed** names a test that did
not run or did not pass, or points at an evidence file that does not exist. A skipped step is reported as
INCOMPLETE, never as a pass. The result of the last run, with counts and the commit, is in
`docs/evidence/release/verify.json`.

**How to read a row**

- **Check** names what proves the row: `e2e:"…"` a browser test (title contains the text), `db:"…"` a database
  test run through the app's least-privileged role, `unit:"…"` a unit test, `verify:"…"` a step of
  `npm run verify`, `manual:"…"` something a person looked at.
- **Status** is one of **Passed**, **Failed**, **Blocked** (needs something only a person outside this build can
  give), **Unverified** (built or documented, not proven), **Experimental** (works, but the evidence does not
  support relying on it).
- **Tested commit**: every row was last checked against the commit recorded in `docs/evidence/release/verify.json`
  unless the row says otherwise.
- Everything here ran on a Windows x64 development laptop with fictional data, except row R-O8 (the Azure demo
  server). Nothing ran on ARM64, on Oracle Cloud, on a real phone, or with real users. Browser results are desktop Chromium and WebKit emulating phones.

## Status at a glance

"Implemented locally" means built, running and tested on a development laptop with fictional data. It does not
mean deployed, and it does not mean tried by real users.

| Area | Status | What that rests on | Evidence |
|---|---|---|---|
| Visual redesign, map-first Home | **Implemented locally** | Two working Home compositions compared; browser tests at 320, 360, 390 and 430 px, landscape, tablet and desktop, doubled text, a 40-character name, in Chromium and WebKit. No real person has tested it | Sections 1 to 4; `docs/design/home-decision.md`; `docs/evidence/release/home`; `docs/evidence/release/final` |
| Core workflows (entry, guest, care log, follow-ups, photos, reports, moderation) | **Implemented locally** | Browser tests with two and three sessions; database tests through the least-privileged role | Sections 1, 2, 4 and 8; `docs/evidence/access-matrix.md` |
| Real inference on a new upload | **Implemented locally** | A browser sends fresh bytes; the reply names the encoder and the answer follows the reference set | R-A3; `docs/evidence/release/recognition-browser-trace.json` |
| Retrieval quality on unseen cats | **Experimental. Not validated** | Tested once on a held-out public set: three of four targets missed for the shipped settings (17 of 73 known cats offered their true match; 10 of 93 unknown cats wrongly offered one) | R-A9; section 9; `docs/evidence/reid/report.md` |
| Ranew Fieldbook | **Implemented locally** | Database tests of every rule (stamps, review by a different person, corrections, switch, opt-out) and two-session browser tests. Its effect on behaviour is untested; the pilot is a plan | Section 6; `docs/fieldbook.md` |
| Privacy | **Implemented locally** | No coordinate in the map payload, no device location, an account holder's report confined to reporter and moderators, a guest's report to its sender, verified caretakers and moderators (possible-abuse reports to moderators only), metadata stripped from every stored photo, guests confined by the database | R-M2, R-M3, R-M9, R-P4, R-E5, R-A14, R-R2 |
| Cost eligibility (Oracle Always Free) | **Calculator implemented; tenancy not checked** | The preflight aborts over 1,500 OCPU-hours, 9,000 GB-hours or 200 GB and on anything unknown. It has only seen worked examples, never a real tenancy | R-O1, R-O7; `docs/evidence/release/infra/oracle-limits.md` |
| ARM64 runtime | **Unverified** | Every native dependency publishes a linux-arm64 build. Nothing was installed or run on ARM64 | R-O3; `docs/evidence/release/infra/arm64-audit.md` |
| Live HTTPS | **Demo deployed on Azure, not on Oracle** | https://ranew-cats.eastasia.cloudapp.azure.com on one x64 Azure for Students server since 26 December 2026. Oracle rejected the sign-up card, so the Oracle plan is still not run | R-O8, R-O6; `docs/deploy-azure.md` |

## Evidence index

| Looking for | Open |
|---|---|
| The last verification run: steps, counts, commit | `docs/evidence/release/verify.json` |
| Every browser test and its outcome | `docs/evidence/e2e-summary.json` |
| Home: compositions A and B, decision, measurements | `docs/design/home-decision.md`, `docs/evidence/release/home` |
| Before and after, 390 px | `docs/evidence/release/before/390`, `docs/evidence/screenshots/390` |
| Final screens at 320 and 430 px in two engines | `docs/evidence/release/final` |
| The second critique and the five defects fixed | `docs/evidence/review.md` |
| Recognition: dataset, split, freeze, results, limits, recommendation | `docs/evidence/reid` |
| What is a model, what is a rule, what a person decides | `docs/evidence/release/ai-and-moderation.md` |
| Fieldbook rules, tests, pilot plan | `docs/fieldbook.md`, `docs/evidence/release/fieldbook` |
| Who can read and write what | `docs/evidence/access-matrix.md` |
| Load test, Oracle limits, ARM64 audit, preflight examples | `docs/evidence/release/infra` |
| Deployment runbook (Oracle: not executed; the same scripts ran on Azure) | `docs/deploy-oracle.md`, `docs/deploy-azure.md`, `deploy/oracle` |
| Photographs, map data, models, fonts and their licences | `docs/evidence/asset-attribution.md` |
| What is still open | `docs/evidence/unresolved-risks.md` |
| Human test protocol (not yet run) | `docs/design/human-test-protocol.md` |
| The 150-second walkthrough | `docs/demo-sequence.md` |

## From a fresh checkout

Node 24 and npm; Windows 11 is the only system this was run on. No accounts, keys or Docker.

```
npm install
npm run setup          # local secrets, bundled PostgreSQL, migrations
npm run models:pull    # one-off download of the local models
npm run db:seed        # the fictional Yishun record
npm run dev            # http://localhost:3000, then "Continue as guest"
npm run verify         # everything in this checklist that a machine can check
```

`npm run verify` needs the models (the browser tests use real inference) and takes about 25 minutes on the
laptop it was written on. It ends with PASSED, FAILED or INCOMPLETE and a count per step. The fresh-checkout
path was last exercised end to end for the previous release, not for this commit (R-X6).

## 1. Entry, guest demo, wording

| ID | Requirement | Route · files | Check | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-E1 | Entry screen: wordmark, "Welcome!", one photograph, one line, "Log in as caretaker", "Continue as guest" with a quiet "Demo" label, no button that grants privileges | `/sign-in` · `src/app/(auth)/sign-in/page.tsx` | e2e:"entry screen: Welcome!" | All present; no moderator or persona button on the page | `docs/evidence/release/home/entry-390.png` | Passed |
| R-E2 | Guest entry in one tap, landing on the Yishun map | `/sign-in` → `/` | e2e:"guest entry is one tap" | 1 tap | `docs/evidence/release/home/measurements.json` | Passed |
| R-E3 | Guest identity is issued by the server, expires, holds no membership, and is confined to the fictional demo by the database | `db/migrations/0006_yishun_map_guest.sql`, `src/server/auth.ts` | db:"is issued without any input from the visitor" db:"holds no membership" db:"is refused when the demo is switched off" db:"expired guests are removed" | As stated; capped at `GUEST_MAX_LIVE`, removed after `GUEST_TTL_HOURS` | `tests/db/guest.test.ts` | Passed |
| R-E4 | Guest practice log: private to that guest, survives a reload, never changes what anyone else sees, cannot be forged into a shared log | `src/app/actions/care.ts`, `care_logs.sandbox_owner` | db:"saves, shows for that guest, and changes nothing anyone else sees" db:"survives a reload" db:"a guest cannot forge a shared log" e2e:"guest: a sighting is saved in two taps" | As stated | `tests/db/guest.test.ts` | Passed |
| R-E5 | Guests cannot upload, attach evidence, give an exact place, moderate, see exact spots or write anything shared; each of those offers sign-in instead. A guest can send a report in words (section 11) | `/guest` · `src/web/session.ts` | db:"no cats, follow-ups, photos, likes, report places, evidence, profile edits or exact spots" e2e:"guest: no uploads" | Refused by the database and by the routes (403), with a sign-in explanation | `tests/db/guest.test.ts` | Passed |
| R-E6 | Guest Identify uses prepared examples, labelled as such, and runs the real matching on them | `/identify` · `src/components/scan/ScanFlow.tsx`, `src/app/api/identify/example/[key]/route.ts` | e2e:"guest identify: a prepared example runs the real matching" db:"a guest may match against the fictional demo references only" | Three labelled examples; nothing is stored | `e2e/02-ai.spec.ts` | Passed |
| R-E7 | Sign-up, invite, password reset and sign-out still work | `/sign-up`, `/join`, `/reset` | e2e:"a new neighbour signs up" e2e:"signing out clears access" | As stated | `e2e/01-core.spec.ts` | Passed |
| R-E8 | "Willow Court" replaced by "Yishun" in seeds, labels, fixtures and tests; Asia/Singapore; existing demo rows renamed by an idempotent migration; "Demo data" stays visible | `scripts/lib/seed-demo.ts`, `db/migrations/0006_yishun_map_guest.sql` | unit:"the fictional neighbourhood is Yishun everywhere" e2e:"Home at phone size" | No other mention in shipped source; historical migrations untouched | `tests/unit/copy.test.ts` | Passed |
| R-E9 | Home boilerplate ("Order suggested by the language model…", "A cat can appear under more than one reason…") removed; plain observations instead; nothing says a cat is starving, missing or sick | `/` · `src/lib/status.ts`, `src/server/domain/home.ts` | unit:"the removed Home explanations are gone" unit:"nothing says a cat is starving" e2e:"Home shows the seeded picture" | "No feed logged today", "Last seen 4 days ago", "Check requested" | `tests/unit/copy.test.ts` | Passed |
| R-E10 | "How Ranew helps" under Me, written from the features that are switched on; linked from Identify and Report; who can read a report is explained before sending | `/me#how`, `/identify`, `/report` · `src/server/features.ts` | unit:"mentions photo matching, voice, writing help and the Fieldbook only when each is enabled" unit:"always says who can read a report" e2e:"caretaker: the report form is one tap from Home" | As stated | `src/server/features.ts` | Passed |

## 2. Art direction, Home and interaction

| ID | Requirement | Route · files | Check | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-H1 | Two working Home compositions on the same data (A: portrait strip and collapsed sheet; B: no strip, one sheet with next-cat control), paired pictures, decision table | `/` and `/?v=b` · `src/components/home/HomeScreen.tsx` | e2e:"variation B (no strip" manual:"paired images compared" | A kept: 1 tap to any cat against several steps in B; B stays reachable only as `?v=b` for the record | `docs/design/home-decision.md`, `docs/evidence/release/home/a-selected-390.png`, `docs/evidence/release/home/b-selected-390.png` | Passed |
| R-H2 | Home at 390×844: compact header with Map / List, dominant map, one "Needs help" filter with its count, portrait strip in step with the map, one sheet; nothing scrolls | `/` | e2e:"Home at phone size" | Map is the largest element; collapsed sheet reads "3 cats need a check" from the data | `docs/evidence/release/home/home-390.png`, `docs/evidence/release/home/measurements.json` | Passed |
| R-H3 | A marker shows the last feeding in one tap; Back closes the sheet before leaving; a reload keeps the selection | `/?cat=…` | e2e:"a marker shows the last feeding in one tap" | 1 tap | `e2e/00-entry-home.spec.ts` | Passed |
| R-H4 | Feed or Sighting saved in at most two taps from the selected cat; time shown as now with a link to change it; the area suggested from the last record is shown as such and can be changed; nothing is recorded silently | `src/components/home/CatSheet.tsx`, `src/app/actions/care.ts` | e2e:"Ben logs a feed in two taps" e2e:"guest: a sighting is saved in two taps" | 2 taps each | `docs/evidence/release/home/home-390-sighting.png` | Passed |
| R-H5 | A repeat feed is warned about first; a double tap or a retry writes one log; success is shown only after the server answers; a failed save keeps the choice | same | e2e:"a second feeding soon after" e2e:"a double tap on Save records one log" e2e:"offline: a save that cannot reach the server" db:"a retry and a concurrent double tap with the same request id never duplicate the row" | As stated | `e2e/08-resilience.spec.ts` | Passed |
| R-H6 | Private Report form within two taps of Home, with or without a cat selected | `/report` | e2e:"caretaker: the report form is one tap from Home" | 1 tap | `e2e/00-entry-home.spec.ts` | Passed |
| R-H7 | Navigation is Map, Cats, Identify, Photos, Me; Identify one tap from any tab; earlier routes still open | `src/components/Nav.tsx` | e2e:"no WCAG A/AA violations found by axe" e2e:"layout holds at" | Five destinations; `/add`, `/log`, `/cats`, `/photos`, `/report`, `/moderation` unchanged | `docs/evidence/screenshots/390/me.png` | Passed |
| R-H8 | List does everything the map does; a cluster opens a photo list; filter, strip, list, map and sheet agree | `/?view=list` | e2e:"a cluster opens a photo list" unit:"the Needs help filter keeps only those cats and the same count" | As stated | `docs/evidence/release/home/list-390.png` | Passed |
| R-H9 | If the street drawing fails to load, the cats are still reachable through the list | `src/components/home/YishunMap.tsx` | e2e:"if the street drawing fails to load" | Notice with "Open the list" | `e2e/00-entry-home.spec.ts` | Passed |
| R-H10 | Holds at 320, 360, 390 and 430 wide, a phone on its side, tablet and desktop: no sideways scrolling, markers on the map, the sheet usable, the chosen portrait above the sheet and not covered | `/` and every main screen | e2e:"Home holds at" e2e:"layout holds at" e2e:"final screens at 320 and 430" | As stated. At 320×568 the page header and zoom buttons step aside while a sheet is open | `docs/evidence/release/home/home-320-sighting.png`, `docs/evidence/release/home/home-landscape.png`, `docs/evidence/release/home/home-desktop.png` | Passed |
| R-H11 | Tap targets at least 48 px, form text at least 16 px | all | e2e:"controls are large enough to tap and form text is at least 16px" | As stated | `docs/evidence/accessibility.md` | Passed |
| R-H12 | Automated accessibility scan with no serious or critical findings, including guest and entry screens | all | e2e:"no WCAG A/AA violations found by axe" | 0 violations on the scanned screens. A scan finds only part of what matters; see the manual notes | `docs/evidence/accessibility.md` | Passed |
| R-H13 | Keyboard only: skip link, a marker can be reached and opened, focus moves into the sheet and returns | all | e2e:"keyboard: a marker can be reached and opened" e2e:"keyboard: skip link" | As stated | `e2e/04-quality.spec.ts` | Passed |
| R-H14 | Reduced motion respected, including the Fieldbook stamp | all | e2e:"reduced motion is respected" e2e:"reduced motion: the card is simply there" | As stated, in Chromium and WebKit | `e2e/06-fieldbook.spec.ts` | Passed |
| R-H15 | Text at twice its size, a 40-character name, and a dropped connection do not break the screens | all | e2e:"text at twice its size" e2e:"a very long name wraps or shortens" e2e:"offline: a save that cannot reach the server" | Page scrolls as a whole instead of squeezing the sheet; five destinations stay on screen | `docs/evidence/release/home/home-390-text-200.png`, `docs/evidence/release/home/home-320-long-name.png` | Passed |
| R-H16 | Final screens captured at 320 and 430 in Chromium and WebKit and looked at | all | e2e:"final screens at 320 and 430" manual:"each picture opened and reviewed" | See the critique for what was found and fixed | `docs/evidence/release/final`, `docs/evidence/review.md` | Passed |
| R-H17 | Palette, local heading face, line icons with labels, separators not cards-in-cards, no sparkle icons, no emoji as controls | `src/app/globals.css` | unit:"no decorative sparkle icon is imported anywhere" manual:"screens reviewed against the brief's list" | Bricolage Grotesque served locally; red only for attention | `docs/design/home-decision.md` | Passed |
| R-H18 | The three design skills read at pinned revisions and applied by hand (no installers run) | — | manual:"guidance read and applied" | Notes on what was accessible and what was applied | `docs/design/skill-notes.md`, `docs/design/critique-before.md` | Passed |
| R-H19 | Unprompted tasks with at least three fresh people | — | manual:"not run" | No testers were available to this build. Protocol written; no participants were invented | `docs/design/human-test-protocol.md` | Unverified |
| R-H20 | Profile, searchable grid, gallery, likes, reviewed captions and report history still work | `/cats`, `/cats/[id]`, `/photos`, `/me/reports` | e2e:"search and filters narrow the cat grid" e2e:"photos: share with a reviewed caption" e2e:"photos: gallery-only sharing" e2e:"the reporter sees status and updates" | As stated | `e2e/03-community.spec.ts` | Passed |

## 3. Photographs

| ID | Requirement | Route · files | Check | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-P1 | The team's three photographs found by content and processed into metadata-free masters and welcome pictures; the drawing used only as a layout reference; no unprocessed original is public | `assets/team/manifest.json`, `scripts/ingest-team-photos.ts`, `public/entry` | verify:"photos" | 3 masters and 8 welcome pictures carry no EXIF, XMP or IPTC | `assets/team/manifest.json` | Passed |
| R-P2 | Focal points stored per purpose (avatar, card, hero), not one centre crop; tag and lift details kept out of the crops | `assets/team/manifest.json`, `photos.focal` | unit:"a portrait re-cut from a saved crop is square, metadata-free" manual:"crops looked at at 40, 56 and 96 px in the crop control" | Ginger, Oreo and Kopi crops follow the brief's focus points | `docs/evidence/screenshots/390/cat-edit.png` | Passed |
| R-P3 | A crop control for the owner, the person who added the cat, or a moderator; refused for anyone else and for crops outside the photo | `/cats/[id]/edit` · `src/components/PortraitCrop.tsx`, `api.set_photo_focal` | e2e:"portrait crop: a moderator moves the crop" db:"the photo's owner and a moderator may set it" db:"another member, a guest and another neighbourhood's moderator are refused" db:"a crop outside the photo, or not shaped like a crop" | The small portrait really changes and stays metadata-free | `tests/db/recognition.test.ts` | Passed |
| R-P4 | Uploads validated by content, bounded in bytes and pixels, re-encoded with orientation applied and EXIF, GPS and XMP removed before storage, derivatives or inference; proven with a real GPS fixture | `src/server/images.ts` | unit:"the fixture really carries GPS coordinates" unit:"re-encodes and strips EXIF, GPS and XMP" unit:"rejects what is not a usable photo" unit:"refuses a decompression bomb" unit:"the medium size carries no EXIF" | As stated | `tests/unit/images.test.ts` | Passed |
| R-P5 | One animal, one identity; the other fictional cats use different permitted photographs, with credits | `assets/cats/roles.json` | manual:"roles file and credits read" | Ginger, Oreo and Kopi use only the team's photographs; the stock folders with those names are no longer enrolled | `docs/evidence/asset-attribution.md`, `assets/cats/roles.json` | Passed |
| R-P6 | Rights to the three team photographs confirmed before any public release | — | manual:"not confirmed" | The team must confirm who took each photograph and that it may be published. Nothing has been published | `docs/evidence/asset-attribution.md` | Blocked |

## 4. Yishun map and privacy

| ID | Requirement | Route · files | Check | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-M1 | Real Yishun geography in an original quiet style, served from the app itself, attributed, with no keys, no tile server and no cat data in it | `public/map/yishun.json`, `scripts/map/build-yishun.ts`, `src/components/home/YishunMap.tsx` | verify:"map" unit:"places Yishun MRT inside the map" | Georeferenced drawing built offline from an OpenStreetMap extract (the brief's lighter alternative to MapLibre and PMTiles); 305 kB, 102 kB gzipped | `docs/design/home-decision.md` | Passed |
| R-M2 | Caption "Last seen · Approximate areas"; no location request, user dot, trail or directions | `/` · `next.config.ts` (Permissions-Policy) | e2e:"Home at phone size" | Caption always shown; the page never calls the location API and the header forbids it | `e2e/00-entry-home.spec.ts` | Passed |
| R-M3 | The server sends broad zone ids and names only; no coordinate of any cat reaches the browser, even for a verified caretaker | `src/server/domain/home.ts` | db:"carries zone ids and names, never a coordinate of any cat, even for a verified caretaker" e2e:"the page a caretaker or guest receives holds zone names" | As stated | `tests/db/guest.test.ts` | Passed |
| R-M4 | The marker follows the latest directly confirmed sighting; food left without seeing the cat never moves it; a sighting without an area keeps the last one | `src/server/domain/cats.ts` | db:"food left without seeing the cat does not move it; a dated sighting with an area does" db:"a sighting without an area keeps the last known area" db:"voiding recomputes status" | As stated | `tests/db/guest.test.ts` | Passed |
| R-M5 | A cat with no dated sighting in an area is listed as "Area unknown" and never drawn at an invented point | same | db:"a cat with no dated sighting in an area is listed as Area unknown, not placed" unit:"leaves out cats with no dated sighting in an area, a hidden zone, or a hidden cat" e2e:"a very long name wraps or shortens" | As stated | `tests/unit/map-view.test.ts` | Passed |
| R-M6 | "Needs help" is one shared rule: an open follow-up, no sighting in 72 hours, or no feed logged after the check hour (noon by default); one marker per cat with a red ring, an icon and a spoken reason; a claim does not clear it | `src/lib/status.ts` | db:"agrees with the seeded picture: three cats need a check, each for one stated reason" db:"a claim is not a completed action, and a feeding never resolves it" e2e:"Home shows the seeded picture" e2e:"a follow-up is claimed once" | Mochi: no feed today. Oreo: last seen 4 days ago. Kopi: check requested | `tests/unit/status.test.ts` | Passed |
| R-M7 | Overlapping cats show one cluster with a total and an attention count that opens a photo list; holds for 6, 50 and 250 markers | `src/lib/map/view.ts` | e2e:"a cluster opens a photo list" unit:"keeps the centre over the drawn map and shows at most a bounded strip of plain lawn beyond it" unit:"the opening view has every zone on screen" | As stated | `tests/unit/map-view.test.ts` | Passed |
| R-M8 | A moderator can hide a cat or a zone from the map, with a reason kept in the audit log; members cannot | `/cats/[id]` · `src/components/MapVisibility.tsx`, `api.set_cat_map_hidden` | db:"a moderator can hide a cat or a zone from the map; members cannot" e2e:"a moderator hides a cat from the map" | Marker goes within seconds on another device; the list says "Area hidden" | `e2e/03-community.spec.ts` | Passed |
| R-M9 | A confidential report never changes a marker, a count or the feed | `db/migrations/0002_security.sql` | db:"reports never appear in shared counts or metrics" db:"unrelated member: nothing, by any route" | As stated | `tests/db/stage3.test.ts` | Passed |
| R-M10 | A second device sees a new feed within five seconds; the other neighbourhood sees nothing | `src/components/LiveRefresh.tsx` | e2e:"Ben logs a feed in two taps from the selected cat and Aisha's open screen updates within five seconds" e2e:"another neighbourhood cannot open" db:"the other neighbourhood gets none of it" | As stated | `e2e/01-core.spec.ts` | Passed |
| R-M11 | Exact spots stay behind the separate verified-caretaker permission | `/cats/[id]` | e2e:"exact spots: shown to a verified caretaker" db:"exact cat location: verified caretakers only" | As stated | `docs/evidence/access-matrix.md` | Passed |

## 5. AI that earns its compute

| ID | Requirement | Route · files | Check | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-A1 | Models run on Ranew's own server; no paid inference; no provider secret or server code in what the browser receives | `worker/`, `src/server/ai/worker.ts` | verify:"bundle" unit:"providers disabled: no network call is made" | As stated | `docs/evidence/release/ai-and-moderation.md` | Passed |
| R-A2 | Language-model work is out of the default path: the model-ranked daily summary is deleted, writing help is off unless `AI_WRITING=1`, and maps, logs and reports never wait on a language model | `src/server/features.ts` | e2e:"character bio: assembled from approved facts" e2e:"photos: caption ideas are suggestions" e2e:"report: wording help keeps the original" | Default profile loads the detector, the image encoder and speech-to-text only | `docs/evidence/release/ai-and-moderation.md` | Passed |
| R-A3 | Question 1, does a new upload really run inference: a signed-in caretaker's browser sends fresh bytes under a random name through the production endpoint; the reply names the encoder, vector size, scope and times; the answer changes when the reference set changes | `/identify` · `src/server/ai/identify.ts` | e2e:"recognition runs for real: the answer follows the approved reference set" | Same photograph: the new cat is nowhere in the reply → first in the reply once one reference is approved → gone again once it is removed. Encoder time on this laptop is over the 3 s target (see section 9) | `docs/evidence/release/recognition-browser-trace.json` | Passed |
| R-A4 | Search is scoped before ranking: own neighbourhood, approved references only, at most three per cat, one encoder version, withdrawn photos out at once, vectors unreadable | `api.match_refs` · `db/migrations/0009_identify_reference_cap.sql` | db:"returns only this neighbourhood's approved references" db:"never mixes encoder versions or vector sizes" db:"a held, removed or no-longer-reference photo stops matching at once" db:"at most three references per cat take part" db:"nobody can read the stored vectors directly" db:"an empty index returns nothing" | As stated | `tests/db/recognition.test.ts` | Passed |
| R-A5 | Up to three distinct cats offered as "possible matches" with markings to compare; below the threshold "No clear match" and a list labelled "Similar-looking cats, not a match"; nothing linked, logged or saved until the person confirms; "none of these", search by name and "add a cat" always offered | `src/components/scan/ScanFlow.tsx`, `src/lib/identify.ts` | e2e:"identify: a held-out photo of Pepper is offered as a possible match" e2e:"identify: a held-out photo of Mochi is not close enough" e2e:"identify: a cat that is not enrolled gets no suggestion" unit:"returns at most three cats, best reference per cat" unit:"returns nothing when every score is under the floor" unit:"when nothing reaches the floor, lists the nearest three cats as similar-looking" | As stated; no percentages or scores are shown, and no "Closer match" label | `docs/evidence/release/final/identify-candidates-390.png`, `docs/evidence/release/final/identify-similar-390.png`, `docs/evidence/release/final/identify-no-match-390.png` | Passed |
| R-A6 | No cat, several cats, not a photo, timeout, overload and a stopped worker each give a plain message and leave manual lookup working | `src/server/ai/worker.ts` | e2e:"identify: a photo with no cat gives no candidates" e2e:"identify: a file that is not a photo is refused" unit:"timeout: a worker that never answers is abandoned at the deadline" unit:"server errors, overload and an unreachable worker become distinct, non-throwing failures" | As stated | `tests/unit/ai-guards.test.ts` | Passed |
| R-A7 | Encoders compared on development data only: a colour baseline, the encoder already in the app, and other compact pretrained encoders, float and quantised, cropped and uncropped | `eval/reid/08-benchmark.ts` | verify:"reid" manual:"benchmark output read" | Development raw top-1: DINOv2-small 73.3%, CLIP ViT-B/32 45.3%, MobileNetV4-small 45.3%, colour histogram 13.3%. The encoder already in the app was kept | `docs/evidence/reid/model-comparison.md` | Passed |
| R-A8 | A labelled test set split by capture session before any processing, duplicates audited, unknown cats never in the gallery, everything frozen before the final set was opened | `eval/reid/` | verify:"reid" manual:"freeze record and manifests read" | Frozen 14:49 UTC, final run 15:35 UTC on 24 Dec 2026, once. 35 identity folders excluded for shared files. Sessions were marked by eye from contact sheets, because the dataset has no timestamps | `docs/evidence/reid/frozen.json`, `docs/evidence/reid/split-manifest.md`, `docs/evidence/reid/duplicate-audit.md`, `docs/evidence/reid/dataset-and-licence.md` | Passed |
| R-A9 | Questions 2 and 3, the same cat in another photograph and knowing when nobody matches, against the gates fixed in advance: at least 80% known top-3 after abstention, at most 10% unknown false suggestions, at least 90% accepted top-1 precision with at least 60% coverage | `eval/reid/10-final.ts`, `eval/reid/tools/check-gates.ts` | verify:"reid" | **Three of four gates missed** for the shipped settings: 23.3% (17 of 73), 10.8% (10 of 93), 100% (6 of 6), 8.2% (6 of 73). The app therefore labels photo matching Experimental and puts search by name first. The check passes only because the app's settings and wording agree with this record | `docs/evidence/reid/report.md`, `docs/evidence/reid/limitations.md`, `docs/evidence/reid/gate-check.json` | Experimental |
| R-A10 | Smart entry: "Fed Mochi half a can, she's limping", negation, future plans and "left food but didn't see Oreo" give a draft to confirm; nothing is invented or saved by itself | `/log` · `src/lib/smartlog/rules.ts` | e2e:"typed smart log: a draft to confirm" e2e:"negation" e2e:"an unknown or ambiguous cat is asked about" unit:"plans and hearsay are not logged" | Fixed rules, described as such | `docs/evidence/model-evaluation.md` | Passed |
| R-A11 | Voice note to an editable draft with a real speech model; a denied microphone has a typed route | `/log` | e2e:"voice: a spoken note is transcribed" e2e:"microphone denied" | Synthetic test voice only | `docs/evidence/voice-eval.json` | Passed |
| R-A12 | Shared text is checked on the server for phone numbers, unit addresses, coordinates and accusations on every write path, described to people as fixed rules | `db/migrations/0002_security.sql`, `src/lib/safety.ts` | db:"shared notes refuse addresses, coordinates, contacts and accusations on every write path" e2e:"photos: share with a reviewed caption" unit:"always says who can read a report" | Rules, not a model; never called AI in the app | `docs/evidence/release/ai-and-moderation.md` | Passed |
| R-A13 | A trained text classifier for prioritising review, benchmarked on held-out local-language examples | — | manual:"not built" | No permitted labelled local data was found, so none was trained and none is claimed | `docs/evidence/release/ai-and-moderation.md` | Blocked |
| R-A14 | Reports stay private: reporter and this neighbourhood's moderators only; New → Reviewing → Referred → Closed with reasons; nothing from a report enters a model, the map, the feed, the game or counts | `/report`, `/moderation` | db:"unrelated member: nothing, by any route" db:"requires a reason, a valid transition and a current version" db:"reports never appear in shared counts or metrics" e2e:"moderators: unverified sees the report without the exact place" | As stated | `docs/evidence/access-matrix.md` | Passed |
| R-A15 | Overdue thresholds learned from each cat's usual interval | — | manual:"not built" | Only fictional demo history exists, so the comparison would mean nothing. Left out; fixed thresholds stay | `docs/evidence/release/ai-and-moderation.md` | Blocked |

## 6. Ranew Fieldbook

| ID | Requirement | Route · files | Check | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-F1 | First saved direct sighting of a cat stamps that member's card once ("You met Ginger!"), privately; repeats add nothing | `/me/fieldbook` · `db/migrations/0007_fieldbook.sql`, `src/server/domain/fieldbook.ts` | db:"a first sighting stamps the card once; a repeat sighting adds nothing" e2e:"first hello: Ben's first saved sighting of Ginger stamps his card once" | As stated; the note can be dismissed and never blocks | `docs/evidence/release/fieldbook/first-hello-stamp-390.png`, `docs/evidence/release/fieldbook/card-met-390.png` | Passed |
| R-F2 | Identify, search and typed entry are equal; a rejected or unsaved identification earns nothing | same | db:"identifying by hand, by search or by a typed sentence is the same" db:"an identification that was rejected, or confirmed but never saved, earns nothing" | As stated | `tests/db/fieldbook.test.ts` | Passed |
| R-F3 | A retry, a double tap or two tabs give exactly one stamp | same | db:"a retry with the same request id, and two tabs saving at once, end with exactly one stamp" | As stated | `tests/db/fieldbook.test.ts` | Passed |
| R-F4 | Feeding, water, grooming, vet logs, repeat sightings and food left unseen earn nothing | same | db:"repeated feeds, water, grooming and vet logs never move a card past the first hello" db:"food left without seeing the cat earns nothing, however often" unit:"no points, streaks, leaderboards or rarity in the interface" | As stated | `docs/fieldbook.md` | Passed |
| R-F5 | Requests for help: only a moderator asks, for an existing everyday need; claim, answer, independent review, rejection with a reason; a claim or an unreviewed answer earns nothing | `/tasks`, `/tasks/review` · `src/app/actions/fieldbook.ts` | db:"only a moderator can ask, must confirm it is an everyday need, and unsafe text is refused" db:"the full path: claim earns nothing, a submitted answer earns nothing, an independent approval earns one step" db:"a rejection needs a reason" e2e:"a moderator posts a request, cannot pick up their own" | As stated | `docs/evidence/release/fieldbook/review-answers-390.png` | Passed |
| R-F6 | Nobody approves their own answer, by the app or by a direct write; two moderators approving at once give one decision | same | db:"nobody can approve their own answer" db:"two moderators approving at the same moment produce one decision and one contribution" db:"the runtime role cannot write any Fieldbook table directly" | As stated | `tests/db/fieldbook.test.ts` | Passed |
| R-F7 | Stages: one counted contribution per member, cat and Singapore day; three days complete the card; someone who never sees the cat can reach the top stage, marked "Introduced" | `src/lib/fieldbook.ts` | db:"someone who never sees the cat can reach the completed card, marked Introduced" db:"several approvals for the same member, cat and local day count once" db:"midnight in Singapore is the boundary" db:"refuses a date from before the request was picked up, or in the future" | As stated | `docs/evidence/release/fieldbook/card-helping-hand-390.png`, `docs/evidence/release/fieldbook/card-neighbourhood-friend-390.png` | Passed |
| R-F8 | Two real sessions: one caretaker answers, a different person confirms, the card changes and says why | `/tasks`, `/me/fieldbook/[cat]` | e2e:"two people: Aisha does a request" db:"seeds Aisha two confirmed days with Kaya" | "A neighbour confirmed your help with Kaya's profile." | `docs/evidence/release/fieldbook/card-waiting-for-review-390.png` | Passed |
| R-F9 | Corrections undo progress: voided sighting, reopened request, withdrawn approval, moderator invalidation, merged cats, a removed portrait | same | db:"voiding the sighting takes the stamp away" db:"reopening a request, or withdrawing an approval, steps the card back down" db:"a moderator can invalidate a made-up stamp" db:"one card after a merge" db:"a portrait that is removed disappears from the card" | As stated | `tests/db/fieldbook.test.ts` | Passed |
| R-F10 | Nothing celebratory for a hidden cat or when the same save raised a concern; map colours and care details are independent of the game; no report detail in any game table | same | db:"a cat kept off the map earns no stamp and no celebration" db:"a concern raised in the same save is never met with a celebration" db:"no Fieldbook table has a column for a place, a coordinate or a report" | As stated | `tests/db/fieldbook.test.ts` | Passed |
| R-F11 | "Yishun together": a weekly list frozen on Monday, each reviewed request counted once, one shared postcard when it is done, an honest empty state, rollover | Home list, `/me/fieldbook` · `src/components/fieldbook/` | db:"freezes the requests open at Monday 00:00" db:"with nothing on the list it says so" db:"rolls over on the next Monday" e2e:"the weekly list is a plain sentence with a real list behind it" | "1 of 4 requests on this week's list is done and checked." | `docs/evidence/screenshots/390/fieldbook.png` | Passed |
| R-F12 | A runtime switch for everyone and an opt-out for one member; hiding it changes nothing about care | `FIELDBOOK`, `neighbourhoods.fieldbook_enabled`, `fieldbook_prefs` | db:"off for the neighbourhood: no cards, prompts or counts appear" db:"hidden by one member" e2e:"hiding Fieldbook removes it for that member only" | As stated | `tests/db/fieldbook.test.ts` | Passed |
| R-F13 | Guests see a labelled sample that saves nothing | `/me/fieldbook` (guest) | e2e:"a guest sees a labelled sample that saves nothing" db:"a guest's practice log earns nothing" | "Sample — not saved"; no write request is sent | `docs/evidence/release/fieldbook/guest-sample-390.png` | Passed |
| R-F14 | First-sighting rate limit, member self-correction and moderator invalidation against made-up sightings | same | db:"limits how many first sightings one person can collect in a day" db:"a member can take their own stamp off" | As stated. Two people agreeing to approve each other's made-up answers is not prevented by software | `docs/fieldbook.md` | Passed |
| R-F15 | What the game costs: no extra request on Home, no polling, no inference call | same | db:"measures what Fieldbook adds to a care save and to Home" | About 3 ms per care save and per Home load on this laptop, one extra query each, inside an open transaction | `docs/evidence/release/fieldbook/test-summary.md` | Passed |
| R-F16 | Core flows with the game switched off for everyone, and guest uploads switched off | `FIELDBOOK=0`, `GUEST_SCAN=0` · `scripts/e2e-off.ts`, `e2e/09-game-off.spec.ts`, `e2e/11-guest-scan-off.spec.ts` | verify:"e2e-off" | The entry, Home, core-care and community tests pass again with the game off; no card, tray, invitation, weekly list or request screen is left and a first sighting still saves; with uploads off a guest is told so and the samples still run. Counts in `docs/evidence/release/verify.json` | `docs/evidence/release/verify.json` | Passed |
| R-F17 | Offline card state, a notice when an answer is reviewed, archived cats | — | manual:"not built" | Not built. A card needs a connection; a reviewed answer is seen on the next visit; the app has no archived state for cats | `docs/fieldbook.md` | Unverified |
| R-F18 | An opt-in pilot comparing care-only with Fieldbook, with guardrails | — | manual:"plan written, nothing collected" | Plan only. No participant data was collected and no effect on care is claimed | `docs/fieldbook.md` | Unverified |

## 7. Oracle Always Free

| ID | Requirement | Route · files | Check | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-O1 | A preflight calculator that takes real tenancy figures and aborts when anything is unknown, billable or over 1,500 OCPU-hours, 9,000 GB-hours or 200 GB; tested at the limit, one over, overlapping rollouts, stale totals and 28, 29, 30 and 31-day months | `scripts/oci-preflight.ts`, `scripts/lib/oci-budget.ts` | unit:"exactly at the limit" manual:"example inputs run" | Example plan: PROCEED at 1,488 of 1,500 OCPU-hours and 8,928 of 9,000 GB-hours for a 31-day month; the over-limit example aborts with its reasons. These are worked examples, not a real tenancy | `docs/evidence/release/infra/preflight-example-pass.output.txt`, `docs/evidence/release/infra/preflight-example-abort.output.txt`, `docs/evidence/release/infra/oracle-limits.md` | Passed |
| R-O2 | One-host deployment artefacts: service units, reverse proxy with HTTPS, private database and worker, bounded uploads, queue and timeouts, log rotation, deploy, rollback, backup and restore scripts, recovery after reclamation | `deploy/oracle/`, `docs/deploy-oracle.md` | manual:"scripts and runbook read" | Written and reviewed; **never executed**, because no Oracle host was available | `docs/deploy-oracle.md` | Unverified |
| R-O3 | Every native dependency has a linux-arm64 build at the locked version | `package-lock.json` | manual:"lock file, registry and package contents checked" | A build exists for each. Nothing was installed or run on ARM64 | `docs/evidence/release/infra/arm64-audit.md` | Unverified |
| R-O4 | Load: 10 simulated visitors for 10 minutes with page loads, uploads, care saves and simultaneous reviews; saved ids reconciled; p50 and p95, memory and errors reported | `scripts/loadtest.ts` | unit:"reports an acknowledged save that cannot be found as lost" manual:"run on the development laptop, report read" | 3,069 requests, 0 errors, 0 lost writes (131 of 131 saves found again). Ordinary requests p95 42 to 157 ms. Warm photo matching p95 3.35 s, over the 3 s target. **x64 laptop, not the ARM64 host** | `docs/evidence/release/infra/loadtest-local-x64/loadtest.md` | Passed |
| R-O5 | Peak memory of app, database, proxy and worker under 8 GiB on the real host; ordinary requests p95 under 500 ms; warm matching under 3 s | — | manual:"not measurable here" | Needs the ARM64 host. On the laptop the sampled processes peaked at about 1.1 GiB together and warm matching missed 3 s at p95 (3.35 s); neither figure stands in for the real host | `docs/deploy-oracle.md` | Blocked |
| R-O6 | Tenancy preflight with real usage, provisioning, HTTPS, restart and restore on the real instance | — | manual:"not done" | No Oracle account, credentials or permission to create resources were given to this build, and it will not create an account or a chargeable resource by itself | `docs/deploy-oracle.md` | Blocked |
| R-O7 | No paid dependency and no silent external service | `docs/deploy-oracle.md` | manual:"cost inventory read" | Everything runs on the one host; the name can come from a free dynamic-DNS service or the user's own domain, their choice | `docs/deploy-oracle.md` | Passed |
| R-O8 | A demo reachable over HTTPS, with private ports closed, services restarting at boot and data surviving a reboot | `deploy/oracle/`, `docs/deploy-azure.md` | manual:"server check run on the host after a reboot; guest entry, a guest report and a sample scan tried in a browser" | https://ranew-cats.eastasia.cloudapp.azure.com on an Azure for Students B2as v2 server (2 vCPU, 8 GiB, x64, East Asia). 29 server checks pass. One-tap test accounts are on at the team's request, with a nightly reset of the demo data. Not Oracle, not ARM64, no load test, paid from student credit | `docs/evidence/release/infra/azure-verify-2026-12-26.txt` | Passed |

## 8. Release hygiene

| ID | Requirement | Route · files | Check | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-X1 | One verification command that fails clearly when something was skipped | `scripts/verify.ts`, `scripts/check-checklist.ts` | verify:"types" verify:"lint" verify:"build" | Reports PASSED, FAILED or INCOMPLETE with counts per step | `docs/evidence/release/verify.json` | Passed |
| R-X2 | Roles and grants: guest, unrelated neighbour, unverified caretaker, verified caretaker, moderator, each checked directly against the database | `db/migrations/` | db:"a signed-out connection as the runtime role reads nothing" db:"a member of another neighbourhood cannot read or write here" db:"the runtime role really is unprivileged" db:"unverified moderator: the report and evidence, but not the precise location" | As stated | `docs/evidence/access-matrix.md` | Passed |
| R-X3 | Before and after pictures at 390 px, same browser and data | — | manual:"pairs compared" | 18 "before" screens kept; current screens regenerated by the browser tests | `docs/evidence/release/before/390`, `docs/evidence/screenshots/390` | Passed |
| R-X4 | A 150-second walkthrough with fictional data and a microphone-free route | — | manual:"script follows the tested flows" | Written to the brief's timings; not recorded | `docs/demo-sequence.md` | Passed |
| R-X5 | Second critique of the real screens, five most consequential defects ranked and fixed | — | manual:"critique written" | See the review | `docs/evidence/review.md` | Passed |
| R-X6 | Fresh checkout: install, set up, seed, run, verify | `README.md` | manual:"not repeated for this commit" | Last done for the previous release; the steps are in the README | `README.md` | Unverified |
| R-X7 | Secrets stay out of the repository and out of evidence; a secret-free configuration example | `.env.example`, `deploy/oracle/ranew.env.example` | verify:"bundle" | No secret in the bundle; examples hold placeholders only | `.env.example` | Passed |

## 10. Game and recognition round

For the brief "Make the game visible and the scanner trustworthy". The full requirement ledger, with routes and
artifacts, is `docs/evidence/v3/README.md`; the rows here are the ones `npm run verify` re-checks.

| ID | Requirement | Route · files | Check | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-G1 | Three different navigable compositions built, measured and compared; one kept; prototype code removed from the app | `/` · `docs/evidence/v3/directions/prototype-source.tar.gz` | manual:"measured in the browser at 390×844 and 1440×900" unit:"no decorative sparkle icon" | C kept. Unobscured map: A 68%, B 29%, C 60% | `docs/evidence/v3/directions/comparison.md`, `docs/evidence/v3/directions/measurements.json` | Passed |
| R-G2 | Home: the map keeps at least 60% of a 390×844 screen and 70% of a desktop width; one fictional invitation for a new guest; "Continue your collection" with earned cards for a returning player | `/` · `src/components/home/HomeScreen.tsx` | e2e:"Home at phone size: the map dominates" e2e:"Home on a desktop (1440×900)" e2e:"guest entry is one tap and lands on the Yishun map" e2e:"the map's tray holds the member's own cards" | 60.7% with a tray, 61.1% with the invitation, 92.8% of the width at 1440 | `docs/evidence/v3/directions/measurements.json` | Passed |
| R-G3 | Every pin can be tapped in the opening view at 320, 360, 390 and 430 px, in landscape, on a tablet and on two desktop sizes | `/` · `src/components/home/YishunMap.tsx` | e2e:"Home holds at" | As stated. A phone on its side gets a side-by-side layout; a 568 px tall phone gets a one-row invitation and smaller pins | `docs/evidence/release/home` | Passed |
| R-G4 | Guest game from an empty browser: meet a cat by a confirmed sighting, help on three story days, reach Neighbourhood Friend, with no registration and no human reviewer | `/sign-in` → `/scan?meet=` → `/collection/[catId]/help` · `e2e/10-guest-game.spec.ts` | e2e:"guest game: from an empty browser" e2e:"guest game: choosing a cat and then" e2e:"guest game: the story day cannot be moved on without helping" db:"three credits on three story days make a Neighbourhood Friend; a fourth is refused" | As stated, in Chromium and WebKit | `docs/evidence/release/guest` | Passed |
| R-G5 | The task is a checked answer, not a button: a wrong answer earns nothing and says why; the answer key never reaches the browser; the review is labelled simulated | `/collection/[catId]/help` · `src/server/game/guestTasks.ts`, `src/components/collect/GuestTask.tsx` | e2e:"guest game: a wrong answer earns nothing" db:"the task a guest is sent has no answer in it" db:"a wrong option gets reasoned feedback and no credit" unit:"the browser-safe module exports no checker" | As stated | `docs/evidence/release/guest` | Passed |
| R-G6 | Guests are isolated: no bleed between guests, nothing reaches member tables or metrics, reset clears one guest only, expiry removes everything | `db/migrations/0010_guest_game.sql` | db:"two guests never see each other's cards, credits or story" db:"nothing a guest did reached a member table, a metric, the weekly list or the revision counter" db:"reset clears that guest's tasks, cards, story and practice logs, and nobody else's" db:"expiry removes the guest and everything that was theirs" e2e:"guest game: starting again asks first" | As stated | `docs/evidence/access-matrix.md` | Passed |
| R-G7 | Guest scan: demo cats only, nothing kept, metadata stripped, rate limits and one scan at a time, honest when it cannot run | `/scan` · `src/server/game/guestScan.ts` | db:"is compared with the demo gallery only" db:"reaches the encoder re-encoded, with location and camera metadata gone" db:"one guest's limit: the next scan is refused" db:"one guest scan runs at a time" e2e:"guest scan: a real photo file is compared with the demo gallery only" e2e:"guest scan: a prepared sample runs the real matcher" | As stated | `docs/evidence/release/guest` | Passed |
| R-G8 | Scan shows the person's own crop beside up to three candidates, offers "None of these" and manual search, never confirms by itself, and keeps confirming identity separate from saving a sighting | `/scan` · `src/components/scan/ScanFlow.tsx`, `src/server/ai/identify.ts` | e2e:"identify: a held-out photo of Pepper is offered as a possible match, and nothing is linked until confirmed" e2e:"recognition runs for real" e2e:"guest scan without a camera" | As stated | `docs/evidence/release/recognition-browser-trace.json` | Passed |
| R-G9 | Seven recognition experiments against a frozen baseline on a fresh locked holdout; a measured improvement | `eval/reid/v2` | manual:"one holdout run after the freeze, 25 December 2026" | Right cat suggested 11 of 46 against 9 of 46 and unknown cats shown a suggestion 0 of 36 against 2 of 36, both within their uncertainty; the finalist highlighted nothing. Not shipped. Only 14 of the 20 cats asked for had two held-out photographs | `docs/evidence/reid-v2/report.md`, `docs/evidence/reid-v2/holdout-metrics.json` | Experimental |
| R-G10 | Recognition targets: 80% true top-three suggestions, at most 10% unknown false suggestions, 90% top-one accepted precision, 60% known acceptance | `eval/reid/v2` | manual:"holdout metrics" | Shipped pipeline 20% / 6% / 3 of 3 / 7%; finalist 24% / 0% / undefined / 0% | `docs/evidence/reid-v2/holdout-metrics.json` | Failed |
| R-G11 | Always Free allowance arithmetic for the planned shape, with nothing paid, trial-only or metered | `scripts/lib/oci-budget.ts` | unit:"the allowance is the one the brief fixes" unit:"the planned shape in every month length" unit:"one unit over a cap fails and names the limit" | 31-day month: 1,488 of 1,500 OCPU-hours, 8,928 of 9,000 GB-hours, 100 of 200 GB | `docs/evidence/v3/free-tier.md` | Passed |
| R-G12 | Load: 30 warm scans and 10 visitors for 10 minutes with paired guest and caretaker scans, game on and off; services under 8 GiB, API p95 under 500 ms, warm scan p95 under 3 s | `scripts/load/run.ts` | unit:"the mixed-phase schedule" unit:"what the plan asks of the app's own limits" manual:"two full runs on the laptop" | Both runs: 0 failed requests of about 3,450; services 0.82 and 0.81 GiB; API p95 149 and 237 ms. **Warm scan p95 3.88 s (game on) and 3.15 s (game off): over the 3 s target.** x64 laptop, short of free memory; not Oracle validation | `docs/evidence/v3/free-tier.md` | Failed |
| R-G13 | The same load on the real 2 OCPU ARM64 host | | | Not possible: no host exists | `docs/evidence/v3/free-tier.md` | Blocked |
| R-G14 | Human usability | | | Not tested with anyone outside the team. No result is claimed | `docs/design/human-test-protocol.md` | Unverified |

## 11. Guest reports and the caretaker's answer

Added after the game round, at the team's request: a visitor with no account can tell the caretakers what they saw,
and a verified caretaker can take the report, go and check, and answer. Guests exist only in the fictional demo
neighbourhood, so everything here was exercised on fictional data.

| ID | Requirement | Where | Checked by | Result | Evidence | Status |
|---|---|---|---|---|---|---|
| R-R1 | A guest can send a report in words from Home, a cat's sheet, Community or Profile; no photo, no exact place, no wording help; contact details, links, coordinates and addresses are refused with a reason | `/report` · `src/components/ReportForm.tsx`, `db/migrations/0011_guest_reports.sql` | e2e:"guest report: sent in words, taken and answered" db:"is stored once, marked as a guest's by the database" db:"words only: no exact place and no photo" db:"contact details, links, coordinates and addresses are refused" | As stated; the database, not the browser, marks the report as a guest's | `docs/evidence/v3/reports/01-guest-form.png` | Passed |
| R-R2 | Who reads a guest's report: its sender, the neighbourhood's verified caretakers and moderators. A possible-abuse report: its sender and moderators only. An account holder's report is as private as before. Another guest, an unverified member and another neighbourhood read nothing | row-level security in `0011_guest_reports.sql` | db:"the guest who sent it, and no other guest" db:"verified caretakers read it, except a possible-abuse report" db:"moderators read both, labelled as from a guest" e2e:"guest report: a possible-abuse report goes to moderators only" | As stated | `tests/db/guest-reports.test.ts` | Passed |
| R-R3 | A verified caretaker (or moderator) takes a report, can give it back, and records one of three outcomes once; two caretakers cannot hold one report; a closed report cannot be answered; closing stays a moderator's decision | `/reports` · `src/components/ReportCheck.tsx`, `api.report_check` | db:"only a verified caretaker or a moderator can take a report" db:"the caretaker can give it back, a moderator can free it" db:"recording what was found needs one of three outcomes" db:"a possible-abuse report and an account holder's report cannot be taken" db:"a report with no cat named is answered in words that name no cat" | As stated | `docs/evidence/v3/reports/03-caretaker-list.png` | Passed |
| R-R4 | The guest is told each step in a fixed sentence and never learns the caretaker's name; the guest follows the report in the same browser until the guest session ends | `/me/reports/[id]` | db:"taking it moves it to reviewing and tells the guest, without naming the caretaker" e2e:"guest report: sent in words, taken and answered" | As stated | `docs/evidence/v3/reports/05-guest-answer.png` | Passed |
| R-R5 | Limits: three reports an hour and ten in all per guest, sixty a day from all guests together; a report outlives the guest who sent it | `app.report_guest_rules`, `auth.purge_expired` | db:"one guest can send three reports in an hour and no more" db:"all guests together are capped for the day" db:"a report outlives the guest who sent it" | As stated | `tests/db/guest-reports.test.ts` | Passed |
| R-R6 | A report and its answer change nothing on the map, in the shared revision, in follow-ups or in anyone's collection, and earn nothing | — | db:"a report and its answer never touch the map, the shared revision or anyone's collection" | As stated. Rewarding reports would invite invented ones | `tests/db/guest-reports.test.ts` | Passed |
| R-R7 | Reporting works with the collection game switched off | `FIELDBOOK=0` | verify:"e2e-off" | The report tests are part of the switched-off run | `scripts/e2e-off.ts` | Passed |
| R-R8 | A guest report reaching a real neighbourhood | — | manual:"not built" | Guests exist only in the fictional demo neighbourhood (a database rule). Opening guest reports for a real neighbourhood needs a decision about how a visitor is tied to it (for example a posted link) and about abuse handling at real scale | `db/migrations/0006_yishun_map_guest.sql` | Unverified |


## 9. Results that need more than a table cell

### Recognition (R-A7 to R-A9)

Tested once, on 24 December 2026, on photographs of cats the model had never seen (a public labelled set; no
photograph of it is in this repository). Gallery of 84 cats; 73 photographs of 26 enrolled cats, each from a
capture session that contributes no reference; 93 photographs of 93 cats with no reference at all.

| Target fixed before the test | Required | Shipped settings | Result |
|---|---|---|---|
| A known cat's true match is offered (nothing offered counts as a miss) | at least 80% | 23.3% (17 of 73; interval 12% to 35%) | Missed |
| A cat that is not enrolled is offered a match | at most 10% | 10.8% (10 of 93; interval 5% to 17%) | Missed |
| The "accepted" first answer is right | at least 90% | 100% (6 of 6) | Met |
| Known-cat photographs that are "accepted" | at least 60% | 8.2% (6 of 73) | Missed |

- Without any threshold the true cat is in the nearest three for 89.0% (65 of 73). The model ranks well; it
  cannot tell a cat it knows from one it has never seen.
- The settings the app had before this test (floor 0.62) offered a match for 86 of the 93 unknown cats.
- So recognition is **Experimental**, not validated. The app says so on the Identify page and under
  "How Ranew helps", puts search by name first, offers a "possible match" only above the tested floor, and
  otherwise lists the nearest cats as "similar-looking, not a match".
- Nothing was measured on Yishun's cats. `docs/evidence/reid/limitations.md` lists what does not transfer.

### Load (R-O4, R-O5)

Development laptop (x64, 12 logical cores, 16 GB), production build, 24 December 2026.
`docs/evidence/release/infra/loadtest-local-x64/loadtest.md` has every route.

| Measure | Target | Result |
|---|---|---|
| Requests, errors, lost writes | no lost or duplicated saves | 3,069 requests, 0 errors; 131 of 131 acknowledged saves found again, none duplicated |
| Care save | p95 under 500 ms | p50 36 ms, p95 62 ms |
| Home, cat list, cat profile | p95 under 500 ms | p95 132, 118 and 157 ms |
| Two moderators deciding the same request at once | exactly one decision | 4 rounds: 4 recorded, 4 refused as designed |
| Warm photo matching, one at a time | p95 under 3 s | p50 2.2 s, **p95 3.35 s: missed** |
| 20 uploads at the same moment | bounded, no crash | 4 answered, 16 told "busy, try again" (the queue limit working) |
| Peak resident memory, app + database + worker | under 8 GiB on the real host | about 1.1 GiB on this laptop |

None of this was measured on ARM64 or on Oracle Cloud, so R-O5 and R-O6 stay Blocked.

### Core flows with the game switched off (R-F16)

Part of `npm run verify` since the game round (step `e2e-off`), and on its own as `npm run test:e2e:off`. Two
passes, each against a fresh production server and database on port 3101, Chromium only:

1. `FIELDBOOK=0`: `e2e/00-entry-home.spec.ts`, `e2e/01-core.spec.ts`, `e2e/03-community.spec.ts` and
   `e2e/09-game-off.spec.ts`. The last one confirms the switch was really off in that server: `/api/health` says
   `game: "off"`, no tray, invitation, card, stamp, weekly list or request screen exists for a member or a guest,
   and a first sighting saves with no stamp.
2. `GUEST_SCAN=0`: `e2e/11-guest-scan-off.spec.ts`. A guest's upload is refused with a plain explanation, the
   camera control is absent, and the prepared samples and manual search still work.

The final preview is started without either switch.
