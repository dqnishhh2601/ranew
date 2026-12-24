# Fieldbook: what was tested, and what was not

## After integration (25 December 2026, commit 178f43a)

The section below this one was written before the Fieldbook was wired into the app, when the browser spec had
not been run. Since then it has been integrated and run. These are the current results, from `npm run verify`
(`docs/evidence/release/verify.json`):

| Suite | Result |
| --- | --- |
| Unit tests, whole suite (Fieldbook rules, wording and static screen checks among them) | 225 passed, 0 failed |
| Database tests, whole suite (Fieldbook: stamps, review, corrections, switch, opt-out, cost) | 136 passed, 0 failed |
| Browser spec `e2e/06-fieldbook.spec.ts`, production build, Chromium | 7 passed, 0 failed: weekly list; two people and a separate reviewer; a moderator cannot pick up their own request; first hello stamps once; hiding it for one member; guest sample; reduced motion |
| The reduced-motion test again in WebKit | passed |
| Core flows with `FIELDBOOK=0` (separate run, Chromium) | 43 passed, 0 failed, plus `e2e/09-game-off.spec.ts` confirming the game was off (`game-off-run.json`) |

Pictures from that browser run are next to this file (`first-hello-stamp-390.png`, `card-met-390.png`,
`card-helping-hand-390.png`, `card-waiting-for-review-390.png`, `card-neighbourhood-friend-390.png`,
`review-answers-390.png`, `guest-sample-390.png`).

Two things changed during integration and are reflected in the tests: the demo seed now loads the Fieldbook
demo data itself, and the first-hello browser test picks a cat the person has not met rather than assuming one.

Still not done: offline card state, a notice when an answer is reviewed, bundle-size and browser-memory
measurements for the Fieldbook screens, and the pilot (a plan only; no participant data exists).

## Before integration (kept as written)

Recorded on 24 December 2026 against the working tree, on a Windows development machine that was at 100%
CPU from other jobs for the whole session. No real participant data is involved anywhere: every person and
cat below is a test fixture or part of the fictional demo.

## Results

| Suite | Command | Result |
| --- | --- | --- |
| Rules as plain functions, wording, static checks of the screens | `npx vitest run -c vitest.pure.config.mts tests/unit/fieldbook.test.ts` | **35 passed, 0 failed** (`unit-tests.txt`) |
| Rules against a real PostgreSQL database, as signed-in people through the runtime role | `RANEW_TEST_DB=ranew_test_fb npx vitest run tests/db/fieldbook.test.ts` | **43 passed, 0 failed**, 295 s (`db-tests.txt`) |
| Types | `npx tsc --noEmit` | no errors outside `eval/reid/**` (which is not part of this work) |
| Lint | `npx eslint` on every Fieldbook file | no findings |
| Two-session browser test | `npx playwright test e2e/06-fieldbook.spec.ts` | **written, NOT RUN** |
| The running app (`next dev`, `next build`) | | **NOT RUN** |

Not run, and why: this work was done alongside a rebuild of Home, entry and navigation, with an instruction
not to start servers, build, or run the browser suite. The Fieldbook screens have therefore never been
opened in the running app. What stands in for that here is limited and should be read as such:

- `card-states.html` is the real card, toast, weekly-list and sample components rendered to static markup
  with the project's compiled stylesheet. It was opened at 375 px wide and looked at. It has no photos, no
  data and no working buttons, and it does not prove the pages route, load or submit correctly.
- The page and form code type-checks and lints. Nothing more is claimed for it.

The browser spec also depends on two things outside the Fieldbook files: the demo seed calling
`seedFieldbook`, and the care-save hook that shows the first-hello toast (`docs/fieldbook.md`, "Wiring").

## A slow run is the environment, not the feature

The database suite takes minutes because creating a neighbourhood, or flipping its Fieldbook switch, fires
an older trigger that reads the database server's whole time-zone list, and because the demo is re-seeded
several times (password hashing). On this loaded machine one neighbourhood insert measured 5 s and one update
10 s. Fieldbook's own statements measured in single milliseconds (below). An earlier run timed out on two
tests for this reason alone; the fixture now creates a neighbourhood in one statement and the file's
timeout was raised. No assertion was changed to get a pass.

## What Fieldbook adds, measured

From the "what it costs" test (median of 23, same database, same connection pool, loaded machine):

| | ms |
| --- | --- |
| Care save with the stamp trigger disabled (feature absent) | 12.2 |
| Care save, first sighting (the most the trigger ever does: lookups, rate check, one insert) | 12.0 |
| Care save, repeat sighting | 10.7 |
| Care save, feed with the cat not seen | 10.5 |
| The one extra query after a save (`api.fieldbook_new_stamps`), including opening the session | 4.0 |
| The one extra query on Home (`api.fieldbook_together`), including opening the session | 3.3 |
| An empty session round trip, for comparison | 0.6 |

Reading: the trigger's cost is inside run-to-run noise (the "disabled" figure is not lower). In the app both
extra queries run inside a transaction that is already open, so the session overhead in the last three rows
is not paid again; the added work is roughly 3 ms per care save and 3 ms per Home load on this machine.

By design and by reading the code: no extra HTTP request on Home or after a save, no polling, no
inference call, no image generation, no stored copy of any photo. **Not measured:** JavaScript bundle bytes
and browser memory with Fieldbook on versus off, because no build was run.

## Requirement to evidence

| Requirement | Where it is proved |
| --- | --- |
| First sighting stamps once; repeat sighting adds nothing | db: "a first sighting stamps the card once…" |
| Identify, search and typed sentence are equivalent; rejected or unsaved identification earns nothing | db: "identifying by hand, by search or by a typed sentence…", "an identification that was rejected…" |
| Offline retry, double tap, two tabs → one stamp | db: "a retry with the same request id, and two tabs saving at once…" |
| Food left unseen, repeated feeds, water, grooming, vet → zero | db: "food left without seeing the cat…", "repeated feeds, water…" |
| Seed history and guest practice logs never count; guests cannot write | db: "seeded history never counts…", "a guest's practice log earns nothing…" |
| Voided sighting removes Met; restore brings it back | db: "voiding the sighting takes the stamp away…" |
| Fabricated sightings: member removal, moderator invalidation, rate limit | db: three tests in "first hello" |
| Toast only for the save that earned it; none with a concern, hidden cat or opt-out | db: "first hello: the moment after the save" (2) |
| Only moderators ask; unsafe text refused; asking earns nothing | db: "only a moderator can ask…" |
| Claim and submit earn nothing; independent approval earns one step | db: "the full path…" |
| Reject needs a reason | db: "a rejection needs a reason…" |
| No self-approval, even by direct write | db: "nobody can approve their own answer…" |
| Concurrent approvals → one contribution | db: "two moderators approving at the same moment…" |
| Remote-only member reaches the top stage, marked Introduced | db: "someone who never sees the cat…" |
| One effective contribution per member, cat and local day | db: "several approvals for the same member, cat and local day…" |
| Midnight in Singapore | db: "midnight in Singapore is the boundary…"; unit: "midnight in Singapore is the boundary, not midnight UTC" |
| Backdating refused | db: "refuses a date from before the request was picked up…"; unit: "no backdating" |
| Reopened task, invalidated approval recompute | db: "reopening a request, or withdrawing an approval…" |
| Merged identities: one card, no double reward | db: "a member who met both profiles ends with one card after a merge…" |
| Hidden cat: no stamp, no celebration, no in-person request | db: "a cat kept off the map…" |
| Removed portrait disappears from the card | db: "a portrait that is removed disappears…" |
| Weekly freeze at Monday 00:00; each counted once; one postcard for everyone | db: "freezes the requests open at Monday 00:00…" |
| Weekly rollover | db: "rolls over on the next Monday…" |
| Zero denominator | db: "with nothing on the list it says so…"; unit: "an empty list is a calm sentence…" |
| Switch off: nothing renders, care untouched, switch on restores | db: "off for the neighbourhood…", "a neighbourhood that never switched it on…" |
| Member opt-out | db: "hidden by one member…" |
| Other neighbourhoods and signed-out callers see nothing; runtime role cannot write | db: "nobody outside the neighbourhood…", "the runtime role cannot write any Fieldbook table directly…" |
| No place, coordinate or report data in tables or payloads | db: "privacy" |
| Demo: two historic approvals, one open request, a real weekly list, no stamps; consistent at any seeding moment; wiped cleanly | db: "the fictional demo" (2) |
| Chapter names, reasons, no claims about the animal, no game vocabulary, no emoji | unit: "stages", "wording", "the screens themselves" |
| Toast text, polite live region, dismiss, never a dialog | unit: "the stamp toast says exactly what was agreed…" |
| Reveal 250–450 ms, static under reduced motion | unit: "the reveal is 250 to 450 ms…" |
| Guest sample labelled and client-only | unit: "the guest sample is labelled…" |
| No needs-help red, nothing under 14 px in Fieldbook screens | unit: "never uses the needs-help red…" |
| Game UI absent from report screens | unit: "the game never appears in the report or concern screens" |
| Two real sessions, separate reviewer, earned scene appears | e2e spec written, **not run** |
| Archived cat | not applicable: the schema has no archived state |
