# Ranew • Game and recognition round: evidence index

For the brief "Make the game visible and the scanner trustworthy" and the three reference boards
(Direction C as the foundation, with A's map pins and B's photo comparison and encounter stamps).

Everything here was built and run on one development laptop (x64 Windows) with fictional demo data.
Nothing was deployed, no account was created and nothing was paid for. **Human usability unverified**: no
person outside the team has used this build, and no usability result is claimed anywhere.

Tested revision: `8d7fb12`. Verification run: `docs/evidence/release/verify.json` (PASSED, 25 December 2026 09:10 UTC, no uncommitted changes: types, lint, 322 unit tests, 189 database tests, photo and map checks, the recognition release check, production build, bundle scan, 106 browser tests in Chromium and WebKit, 53 tests with the game or guest uploads switched off, and the checklist).

## Commands

| To do this | Run |
|---|---|
| Start the app with the game on (the default) | `npm run dev`, then open `http://localhost:3000` |
| Guest acceptance from an empty browser | `npm run build` then `npm run test:guest` |
| Everything: types, lint, unit, database, assets, build, bundle scan, browser tests in two engines, then the switched-off run | `npm run verify` |
| Only the switched-off run (game off, guest uploads off) | `npm run build` then `npm run test:e2e:off` |
| Recognition: the integration examples for the frozen finalist | `npm run eval:reid:v2` |
| Recognition: the first-round gate check | `npm run eval:reid` |
| Load and memory, 10 visitors for 10 minutes | start a production instance on port 3200, then `npm run load` (see `free-tier.md` section 6) |
| The after screenshots of the whole guest game | `npm run capture:after -- docs/evidence/v3/after/390x844 390 844` |

The running build says what it is at `GET /api/health`: commit, whether there are uncommitted changes, and
`game: "on" | "off"`.

## Verdicts

Each is one of passed, failed, experimental, blocked or unverified, and each stands on its own.

| Outcome | Verdict | What it rests on | What it does not show |
|---|---|---|---|
| Redesign (Direction C, "Map & Collect") | **Passed** against its measurable rules; visual quality is a judgement, see the board comparison | Compared with the three boards side by side, changed where it fell short, and compared again (`board-comparison.md`). Open map at 390×844: 67.4% for a new guest as recorded by the browser test on the production build (`../release/home/measurements.json`); 60.7% with the tray and 61.1% with the invitation in a one-off measurement of the same kind against the development server (not a committed test); browser tests at 320, 360, 390, 430, landscape, tablet and two desktop sizes; 48 px targets, doubled text, a 40-character name, contrast and labels by axe; three directions built and compared | Human usability unverified. The drawn map and cards are flat vector art; the boards are painted scenes |
| Guest game | **Passed** | `npm run test:guest`: a fresh browser meets a cat, saves a sighting, does three tasks on three story days and reaches Neighbourhood Friend, with wrong answers earning nothing; isolation, reset, leave and expiry in database tests through the least-privileged role | Whether people find it engaging |
| Member game (request, claim, answer, reject, approve by a different person, reversal) | **Passed** | Two-session browser test and the database tests of every rule | Use by a real neighbourhood |
| Live scanner integration | **Passed** for the contract; unchanged model | The person's crop beside up to three candidates, enlargeable references, "None of these", manual search, never auto-confirmed, identity kept separate from saving; a browser sends fresh bytes and the reply follows the reference set | The finalist from the experiments is **not** wired in (see the next two rows) |
| Accuracy improvement | **Experimental. Not demonstrated** | Seven experiments, one frozen finalist, one run on a fresh locked holdout. Right cat suggested 11 of 46 against 9 of 46; unknown cats shown a suggestion 0 of 36 against 2 of 36; both differences are within their uncertainty. One gain is clear of it: right cat in the first three before any rejection, 41 against 36 of 46 | The finalist highlighted nothing where the shipped rule highlighted 3 (all correct), so it is not shipped. Only 14 enrolled cats had two held-out photographs; the brief asked for 20 |
| Model quality gates (80 / 10 / 90 / 60) | **Failed** for both the shipped pipeline and the finalist, except the unknown-cat gate | Shipped: 20% / 6% / 3 of 3 / 7%. Finalist: 24% / 0% / undefined / 0% | |
| Local load | **Failed on one of three targets** | Two full runs on a production build, game on and game off, 25 December 2026: 0 failed requests of about 3,450 each; services 0.82 and 0.81 GiB (target under 8); API p95 149 and 237 ms (target under 500). **Warm scan p95 3.88 s and 3.15 s against a 3 s target.** The game made no measurable difference | It is an x64 laptop that was short of free memory. This is not Oracle validation, and the memory figure is a floor |
| ARM64 | **Unverified** | Every native dependency publishes a linux-arm64 build | Nothing was installed or run on ARM64 |
| Oracle Always Free eligibility | **Calculated, not checked against a tenancy** | Planned shape: one A1.Flex, 2 OCPU, 12 GB, 100 GB. A 31-day month is 1,488 of 1,500 OCPU-hours, 8,928 of 9,000 GB-hours, 100 of 200 GB; the preflight refuses anything over or unknown | No tenancy exists to read real figures from |
| Deployment | **Blocked. Not deployed** | No Oracle account, and none was created | There is no live URL |

## Where the evidence is

| Looking for | Open |
|---|---|
| Before screens (commit f999217, before this round) | `before/390x844`, `before/1440x900`, `before/capture.json` |
| Before and after, side by side at 390×844 (entry, Home, Scan; card, grown card, Collection) | `before-after-1.png`, `before-after-2.png` |
| The evolution in one strip: Met, a task, a wrong answer, the simulated review, Helping Hand, Neighbourhood Friend, the three artworks compared | `evolution.png` |
| After screens, the whole guest game in order, 23 steps at each size | `after/390x844`, `after/320x568`, `after/430x932`, `after/1440x900` |
| The running app against the reference boards, state by state | `board-comparison.md`; the side-by-side sheets are made by `scripts/evidence/compare-boards.py` into `compare/`, which is not committed because the boards are not part of the repository |
| Three directions built and compared, with measurements | `directions/comparison.md`, `directions/measurements.json`, `directions/{a,b,c}` |
| The independent design review and what was changed because of it | `design-review.md` |
| Recognition: audit, holdout, seven experiments, freeze, result | `../reid-v2/report.md`, `../reid-v2/holdout-metrics.json`, `../reid-v2/frozen-v2.json` |
| How the finalist would be switched on, and off again | `eval/reid/v2/integration/INTEGRATION.md` |
| Always Free arithmetic, every process and its memory | `free-tier.md` |
| Load runs | `load/` |
| Every browser test and its outcome | `../e2e-summary.json` |
| The requirement checklist that `npm run verify` re-checks | `docs/release-checklist.md`, section 10 |

## Requirement ledger

Requirement → where it is in the app → code → the check that proves it → artifact. All at the tested revision.

### 0. Starting point

| Requirement | Route | Code | Check | Artifact |
|---|---|---|---|---|
| The running preview says which build it is and whether the game is on | `/api/health` | `src/app/api/health/route.ts` | e2e "game off: no card, stamp, weekly list or request screen anywhere" reads it with the switch off; the guest tests with it on | `before/capture.json` |
| Before screens | all main routes | `scripts/capture/before.ts` | captured from f999217 | `before/` |

### 1. Art direction and Home

| Requirement | Route | Code | Check | Artifact |
|---|---|---|---|---|
| Three different navigable compositions, compared, one kept, prototypes removed | `/` (C); A and B archived | `directions/prototype-source.tar.gz` | measured in the browser | `directions/comparison.md` |
| Entry: "Welcome!", one real portrait, "Play as guest", "Log in as caretaker" | `/sign-in` | `src/app/(auth)/sign-in/page.tsx` | e2e "entry screen: Welcome!, one photo, two ways in" | `after/390x844/01-login.png` |
| Five destinations: Map, Collection, Scan, Community, Profile; old links still open | all | `src/components/Nav.tsx`, redirects in `src/app/(app)` | e2e "guest entry is one tap and lands on the Yishun map", "old addresses still open" | |
| Map at least 60% of the phone screen unobscured, at least 70% of desktop width | `/` | `src/components/home/HomeScreen.tsx` | measured: 67.4% for a new guest and 83.6% of a 1440×900 screen by the browser test (map 92.8% of the width); 60.7% with the tray by a one-off measurement; e2e "Home at phone size: the map dominates", "Home on a desktop (1440×900)" | `directions/measurements.json` |
| One guest invitation ("Meet Ginger"), fictional, never a route to a real cat | `/` → `/scan?meet=` | `CollectionTray` in `HomeScreen.tsx` | e2e "guest entry is one tap…", "guest game: from an empty browser…" | `after/390x844/02-home-invite.png` |
| "Continue your collection" with a real earned card | `/` | same | e2e "the map's tray holds the member's own cards" | `after/390x844/20-home-continue.png` |
| Photo pins; red rim and warning mark for a care need only; small ink stamp for a cat already met; unmet cats never highlighted | `/` | `src/components/home/YishunMap.tsx` | e2e "a marker shows the last feeding in one tap", "the map's tray holds…" (`data-met`) | |
| No GPS, no directions, no coordinates in what the browser receives | `/`, `/scan` | `src/lib/map`, `db/migrations/0006` | e2e "no location is asked for on Home or Scan", "the page a caretaker or guest receives holds zone names, never coordinates"; db map-payload tests | |
| Selected cat: last seen, last fed, reason; Feed, Sighting, Report within two taps | `/?cat=` | `src/components/home/CatSheet.tsx` | e2e "a marker shows the last feeding in one tap", "guest: a sighting is saved in two taps" | `../release/home/a-selected-390.png` |
| Collection is a personal album; the directory of all cats is separate; no percentage, silhouettes, leaderboard | `/collection`, `/cats` | `src/app/(app)/collection/page.tsx` | e2e "the map's tray holds…" (no "?", "locked", "n / m"), unit "the screens themselves" | `after/390x844/06-collection-met.png` |
| 320×568, 390×844, 430×932, 1440×900 and landscape, Chromium and WebKit | all | | e2e "Home holds at …" (8 sizes), "final screens at 320 and 430 in this browser engine", "guest game: the screens hold at 320, 390 and 430 and on a desktop" | `../release/final`, `../release/home` |
| 48 px targets | `/`, game screens | | e2e "the primary navigation and every Home control is at least 48px" | |
| Text at 200%, long names, reduced motion, contrast, labels | all | | e2e "text at twice its size", "a very long name wraps or shortens", "reduced motion: the card is simply there", "no WCAG A/AA violations found by axe" | |
| Denied camera, focus, Back | `/scan`, `/` | `src/components/scan/ScanFlow.tsx` | e2e "guest scan without a camera", "keyboard: a marker can be reached and opened, focus moves to the sheet, Escape returns it", "a marker shows the last feeding in one tap; Back closes the sheet" | |
| A reviewer told only what each unlabeled screen looks like | | | section 6 of `design-review.md` | `design-review.md` |

### 2. Guest game

| Requirement | Route | Code | Check | Artifact |
|---|---|---|---|---|
| A server-issued guest that expires in seven days, in its own fictional world | `/sign-in` | `src/server/auth`, `db/migrations/0006`, `0010_guest_game.sql` | db "the default session, cookie expiry and sandbox all end 168 hours from now", "expiry removes the guest and everything that was theirs" | |
| No bleed between sessions, no shared writable account, nothing reaches production tables | | `0010_guest_game.sql` | db "two guests never see each other's cards, credits or story", "nothing a guest did reached a member table, a metric, the weekly list or the revision counter", "nobody can read or write the guest tables directly, guests included" | |
| "Try a sample" and "Scan a photo": demo cats only, nothing kept, limits, metadata stripped, honest when blocked | `/scan` | `src/server/game/guestScan.ts`, `src/app/api/identify` | db "is compared with the demo gallery only, answered with scope 'demo', and nothing about it is kept", "reaches the encoder re-encoded, with location and camera metadata gone", the six limit tests; e2e "guest scan: a real photo file…", "guest scan with GUEST_SCAN=0…" | `after/390x844/22-scan-start.png` |
| A card only after the guest's own saved sighting, once; identity confirmed separately from saving | `/scan?meet=` | DB trigger in `0010`, `ScanFlow.tsx` | db "the first direct sighting makes one card", "a repeat save earns nothing more", "two tabs saving at once make one card"; e2e "choosing a cat and then "Not now" leaves the collection empty" | `after/390x844/03-scan-is-this.png` to `05-met-reveal.png` |
| The reveal: ink stamp, stage title, portrait, "View collection"; skippable, still under reduced motion | after a first sighting | `src/components/collect/Reveal.tsx`, `CollectCard.tsx` | e2e "guest game: from an empty browser…", "the screens hold … with reduced motion"; unit reveal-duration test | `after/390x844/05-met-reveal.png` |
| Stages Met, Helping Hand, Neighbourhood Friend; "Introduced" for help without a sighting | `/collection/[catId]` | `src/lib/fieldbook.ts`, `src/lib/guestGame.ts` | unit `fieldbook.test.ts`, `guest-game.test.ts`; db "three credits on three story days make a Neighbourhood Friend; a fourth is refused" | `after/390x844/10-task1-reveal-helping.png`, `16-task3-reveal-friend.png`, `17-card-complete.png`, `18-card-compare-earlier.png` |
| "Help this cat" is a task with a checked answer, not a button; the review is labelled simulated | `/collection/[catId]/help` | `src/server/game/guestTasks.ts`, `src/components/collect/GuestTask.tsx` | db "the task a guest is sent has no answer in it", "a wrong option gets reasoned feedback and no credit"; e2e "a wrong answer earns nothing, says why, cannot be sent twice, and can be retried" | `after/390x844/07-task1.png` to `09-task1-simulated-review.png` |
| The server decides stages; a client claim changes nothing | | `src/app/actions/guestGame.ts` | db "a stale tab cannot answer a task that is not the current one", "members, moderators and signed-out visitors cannot use the guest actions" | |
| No streak loss, timers, rankings, hunts, luring or handling | | task texts in `src/lib/guestGame.ts` | unit "an option that would send someone after a cat, or add a feed, exists only as a wrong answer with an explanation" | |
| Reset and leave, each with a confirmation | `/me` | `src/components/collect/GuestControls.tsx` | e2e "starting again asks first and empties the collection; leaving asks first and ends the session" | |
| Member flow: create, claim, submit, reject, approve by a different reviewer, reversal | `/tasks`, `/tasks/review` | `db/migrations/0007_fieldbook.sql` | e2e "two people: Aisha does a request, only a different person can confirm it"; db "a rejection needs a reason…", "nobody can approve their own answer…", "reopening a request, or withdrawing an approval, steps the card back down" | |
| The game can be switched off, and care still works | `FIELDBOOK=0` | | `npm run test:e2e:off`: three "game off: …" tests | |

### 3. Recognition

| Requirement | Code | Check | Artifact |
|---|---|---|---|
| Audit of the shipped pipeline before changing anything | `eval/reid/v2/a01-audit.ts` | reproduces the first round's figures exactly | `../reid-v2/audit.json` |
| A fresh locked holdout | `eval/reid/v2` | locked before any model saw it; 46 known queries of 22 cats, 36 unknown. **Short of the brief**: 14 cats, not 20, had two held-out queries | `../reid-v2/holdout-manifest-summary.json` |
| Experiments B0 to B6, measured against the frozen baseline | `eval/reid/v2` | | `../reid-v2/experiments-table.md` |
| Finalist frozen, then baseline and finalist run once | | | `../reid-v2/frozen-v2.json`, `../reid-v2/holdout-metrics.json` |
| Scan contract: camera or file first; the person's crop beside up to three candidates; enlargeable; "None of these"; "No clear match"; never auto-confirmed | `src/components/scan/ScanFlow.tsx`, `src/server/ai/identify.ts` | e2e "identify: a held-out photo of Pepper is offered as a possible match, and nothing is linked until confirmed", "…Mochi is not close enough…", "an unknown or ambiguous cat…", "recognition runs for real: the answer follows the approved reference set, not the file" | `../release/recognition-browser-trace.json` |
| An underperforming model is labelled Experimental, with a rollback switch, and a worse model is not shipped | `src/lib/scanCopy.ts`, `worker/models.ts` | the shipped matcher is unchanged; the finalist lives in `eval/reid/v2/integration` and is not imported by the app | `../reid-v2/report.md` |

### 4. Always Free

| Requirement | Code | Check | Artifact |
|---|---|---|---|
| 1,500 OCPU-hours, 9,000 GB-hours, 200 GB; no paid upgrade, trial-only dependency or metered fallback | `scripts/lib/oci-budget.ts` | unit `free-tier-allowance.test.ts`, `oci-preflight.test.ts` | `free-tier.md` |
| Load: 30 warm scans, 10 visitors for 10 minutes with paired guest and caretaker scans; services under 8 GiB, API p95 under 500 ms, warm scan p95 under 3 s; game on and off | `scripts/load/run.ts` | unit `load-run.test.ts`; the runs below | `load/` |

| | Game on | Game off |
|---|---:|---:|
| File in `load/` | `2026-12-25T07-53-33Z.json` | `2026-12-25T08-07-31Z.json` |
| Requests (failed) | 3,456 (0) | 3,453 (0) |
| API p95 (target under 500 ms) | 149 ms: pass | 237 ms: pass |
| Warm scan p50 / p95 (target p95 under 3 s) | 3.10 s / 3.88 s: **fail** | 2.34 s / 3.15 s: **fail** |
| Peak memory, three services (target under 8 GiB) | 0.82 GiB: pass | 0.81 GiB: pass |

x64 Windows laptop, short of free memory during both runs; the language and speech models were not loaded. The
full table and how to read it are in `free-tier.md`, section 6. **Never Oracle validation.**

### 5. Finish

| Requirement | Check | Artifact |
|---|---|---|
| Clean install from the lockfile | Commit `8d7fb12` exported with `git archive` into an empty folder (880 files, no `node_modules`): `npm ci` exit 0, `tsc --noEmit` clean, `next build` exit 0, unit tests 322 of 322. The first unit run, made while two other jobs were using the laptop, reported one test file that did not load (288 tests passed; the error was not kept); the same command run twice afterwards, once with the build output moved away, passed 12 files and 322 tests. Database and browser tests were not repeated in the copy: they ran in `npm run verify` on the same commit | |
| One command for everything | `npm run verify` | `../release/verify.json` |
| No difficult test removed, no real path replaced by a mock | The browser tests drive the production build with a seeded database and the real local models. Tests changed in this round are listed below | |

## Design sources and one change each caused

Read by an independent reviewer; the full notes are in `design-review.md`.

| Source | One concrete change it caused |
|---|---|
| `pbakaus/impeccable` | One title per screen, never wrapped: the task, review and reveal screens lost their doubled headings and got one shared step bar (`src/components/collect/bits.tsx`, `StepBar`) |
| `anthropics/skills`, `frontend-design` | Home opens with the product's own object: the tray is the collectible card itself, and an empty tray is the "Meet Ginger" invitation drawn as the card it will become (`CollectionTray` in `HomeScreen.tsx`) |
| `vercel-labs/web-interface-guidelines` (the reviewer did not check whether a separate `web-design-guidelines` repository exists) | `color-scheme: dark` on the petrol frame and a matching `theme-color`, which also fixed white native radio buttons on the task screen (`src/app/globals.css`, `src/app/layout.tsx`) |

## Tests changed in this round, and why

The browser tests were moved to the new screens and names. Where an assertion changed meaning, it is listed.

| Test | Change | Why |
|---|---|---|
| "final screens at 320 and 430…" | On a 568 px tall phone the "Needs help" count is expected to step aside while a cat's sheet is open, and to return when it closes. Before, it was expected to stay | The shortcut row now floats over the map; on the shortest phone it would cover the chosen pin |
| "the map's tray holds the member's own cards…" | "Continue your collection" is a heading and the first card is the way in; "All N" appears once there are three cards | The tray was made smaller to leave 60% of the screen to the map |
| Card links ("front-card", tray, album) | Named by the card inside them ("Ginger's card: Met") instead of a separate label ending "Open it" | axe: a control's spoken name must contain its visible words |
| "guest scan with GUEST_SCAN=0…" | Was skipped; now runs for real in `npm run test:e2e:off` | A skipped test is not a pass |
| "Home holds at …" | New soft check added this round: every pin must be tappable in the opening view | It found pins covered at 320 px and in landscape; both layouts were changed |
| unit "keeps the centre over the drawn map and shows at most a bounded strip of plain lawn beyond it" | Was "never shows anything outside the drawn map" | The opening view must fit every pin clear of the header and the tray, which can need a strip of lawn beyond the drawing's edge. The strip is bounded and the old rule still holds wherever the map is larger than the screen |
| Evidence screenshots and files written by the browser tests | A write that fails with a Windows file-lock error is tried again, up to four times | Three tests failed in one run only because another program held the previous screenshot for a moment. Any other failure still fails the test |
| `eval/reid/tools/check-gates.ts` | Looks for the "Experimental" label on the Scan page (one constant in `src/lib/scanCopy.ts`) instead of the old Identify page | Identify became Scan; the old file is now a redirect |

## After the round: guest reports and the caretaker's answer

Added on 25 December 2026 at the team's request ("guests should also be able to submit reports"). The game brief
said that private reports never change the map; that still holds. What changed is who may send a report and who
reads a guest's.

- A guest sends a report in words from Home, a cat's sheet, Community or Profile. No photo, no exact place, no
  wording help. Contact details, links, coordinates and addresses are refused before sending, with the reason.
- A guest's report is read by its sender and by the neighbourhood's verified caretakers and moderators. A
  possible-abuse report is read by its sender and moderators only. An account holder's report is as private as
  before (reporter and moderators).
- The caretaker's part: **Community → Neighbours' reports**. Take a report ("I'll check"), go and look, record one
  of three outcomes. The guest reads each step on their own report page in a fixed sentence and never sees the
  caretaker's name. Closing a report stays a moderator's decision.
- A report changes nothing on the map, in the shared revision, in follow-ups or in anyone's collection, and it
  earns nothing in the game, so that nobody is rewarded for inventing one.
- Guests exist only in the fictional demo neighbourhood (a database rule from the release round). Reports from
  visitors to a real neighbourhood are not built: checklist row R-R8.

Screens, from the browser test: [`reports/overview.png`](reports/overview.png) (guest form, receipt, caretaker
list, answered, the guest's answer). Requirements and tests: section 11 of
[`../../release-checklist.md`](../../release-checklist.md). Database rules: `db/migrations/0011_guest_reports.sql`.

## Known gaps

- Guest reports reach only the fictional demo neighbourhood; tying a visitor to a real neighbourhood is undecided.

- Human usability unverified.
- The map and the cards are hand-authored vector drawings over real Yishun geometry and unaltered photographs.
  After the changes in `board-comparison.md` they follow the boards' composition, hierarchy and colour; they do not
  reach the boards' painted, isometric illustration.
- On the reference board the tray cards are about 110 px wide; here they are 92 px so that the map keeps 60% of
  the screen.
- The warm-scan target (p95 under 3 s) was missed on the laptop in both load runs. Nothing was tuned for it.
- Recognition targets are missed (see the verdicts). The one supported gain, ordering by the head so that the
  right cat is in the first three more often, is not wired in: the database keeps one vector per reference
  photograph, and the head needs its own.
- Nothing ran on ARM64 or on Oracle. Since 26 December 2026 a demo runs over HTTPS on an x64 Azure for Students
  server (https://ranew-cats.eastasia.cloudapp.azure.com; `docs/deploy-azure.md`). No load test was run against it.
- The team photographs are private demo assets; publication rights must be confirmed before any public release.
