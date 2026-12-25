# Ranew Fieldbook

A private keepsake card for each cat a member has met or helped, plus one shared weekly list for the
neighbourhood. The cat is never changed, scored or ranked; only the member's own card changes, and only
because of something a person did that another person checked.

This file describes the rules **as implemented**. Where the code and this file disagree, the database
migration `db/migrations/0007_fieldbook.sql` is the authority and this file is wrong.

## 1. What a member sees

| Chapter | How it starts | What the card looks like |
| --- | --- | --- |
| (no card) | Looking at any profile | Nothing is locked. Care details and the profile are the same for everyone. |
| Met | The member's first **saved, direct sighting** of that cat | An ivory arched card around the cat's approved portrait, an ivory name plate, and a round ink "Yishun · Met" stamp with the date |
| Helping Hand | One or two **confirmed** helper requests for that cat, on different local days | The same portrait at the same size in a layered gold frame, hibiscus and leaves growing up the lower corners, a petrol name plate. The reason is written underneath. |
| Neighbourhood Friend | Confirmed help on **three different Singapore dates** | The gold frame with a beaded inner line and a finished Yishun scene in the crown of the arch (evening sun, blocks, rain trees), foliage at the foot of the photograph, and the cat's approved story (or, if none is approved, only what the profile records). "How this card grew" shows the earlier artwork side by side. |

A member who has never seen the cat can still reach every chapter through requests that can be done from
home. Their card carries a lettered **Introduced** tag instead of the round mark. The round "met" mark is
only ever earned by a genuine saved sighting, and appears as soon as one exists.

There are no points, streaks, rarity, percentages, rankings, timers or lists of cats still to find. The
album shows only cards that exist.

## 2. What counts, exactly

**Met (the stamp).** A care log that is all of: written by the member through the ordinary save
path; `event_type = 'seen'` or `directly_seen = true`; not voided; not a guest practice log; not demo seed
history; for an active cat that is not kept off the map. The first such log earns one stamp. How the cat
was found (Identify, search, a typed sentence, voice) makes no difference: only the explicit save counts,
and an identification that was rejected or never saved earns nothing.

**A confirmed helper request (a contribution).** All of:

1. A moderator wrote the request down (`profile_detail`, `care_check` or `duplicate_review`) and ticked
   that it is an everyday need, not a welfare concern and not about a person.
2. A *different* member picked it up, answered it, and said when they did it.
3. A moderator who is *not* the person who answered approved it.

Each approved answer is dated by **when the help happened** (not when it was approved). The card counts
distinct local dates in the neighbourhood's time zone, so several approvals on one day move the card once.
The extra work is still recorded as usual.

**Never counts:** picking a request up, time passing, an answer that is waiting, a rejected answer,
ordinary Feed / Water / Groomed / Vet logs, repeat sightings, food left without seeing the cat, photos,
likes, reports, follow-ups, writing a request, reviewing someone else's answer.

## 3. State diagrams

Card stage for one member and one cat. It is recomputed from valid records on every read; nothing stores it.

```
                      first saved direct sighting
        (no card) ───────────────────────────────▶ Met                 [mark: Met]
            │                                          │
            │ 1st confirmed day                        │ 1st confirmed day
            ▼                                          ▼
   Helping Hand [Introduced] ── own sighting ──▶ Helping Hand [Met]
            │  (2nd confirmed day: no visible change)  │
            │ 3rd confirmed day                        │ 3rd confirmed day
            ▼                                          ▼
 Neighbourhood Friend [Introduced] ─ own sighting ─▶ Neighbourhood Friend [Met]

 Every arrow also runs backwards, at once, when its record stops being valid:
   sighting voided or corrected away · stamp removed by the member · stamp invalidated by a moderator
   approval withdrawn · request reopened
```

A helper request:

```
            claim                submit                approve (a different person)
   open ───────────▶ claimed ───────────▶ submitted ───────────────────────────────▶ done
    ▲  ◀─ release ────┘  ▲                    │                                        │
    │                    └──── reject (reason required; the same person may answer again)
    │                                                                                  │
    ├◀──────────── reopen (reason) / withdraw approval (reason) ────────────────────────┘
    │
    └── close (reason; a waiting answer becomes "withdrawn") ──▶ closed ── reopen ──▶ open
```

A first-sighting stamp:

```
   valid ◀──▶ origin_voided      the sighting was voided / restored, or another real sighting exists
   valid ───▶ removed            the member said "that wasn't me"; only a sighting saved afterwards earns it again
   valid ◀──▶ invalidated        a moderator's decision, with a reason; stays until a moderator restores it
   any   ───▶ merged             two profiles were merged; the member keeps one stamp on the surviving profile
```

## 4. Yishun together

- The week runs from local Monday 00:00 in the neighbourhood's time zone.
- The week's list is **frozen**: the requests that were open, in hand or waiting for review at that moment.
  It is rebuilt from the append-only event trail as it stood at the cutoff, the first time anyone opens the
  app that week, so it does not depend on a scheduled job and gives the same answer whenever it is built.
- A request on the list counts as done only when its answer has been approved by someone other than the
  person who gave it. Each request counts once.
- A request closed by a moderator leaves the list. A withdrawn approval or a reopened request puts it back
  as not done.
- Requests written after the cutoff appear at once under Requests and are mentioned as "new since Monday",
  outside the list.
- Nothing on the list: a calm sentence, no bar, no division, and no postcard however much is done later.
- When every request on the list is done and reviewed, one postcard is recorded for that neighbourhood and
  week. It is the same for every member, including those who did none of the work. If an approval is later
  withdrawn the postcard is not shown until the list is complete again.
- No countdown, no percentage, no "almost there".

## 5. Where the truth lives

Stored (PostgreSQL, existing database): first-sighting stamps (member, canonical cat, the care log that
earned it, its time, status, who changed the status, reason, rule version); helper requests; the answers
members submit (occurrence time, submission time, status, reviewer, review time, reasons, rule version); an
append-only event trail per request; the frozen weekly lists; one preference row per member who hides
Fieldbook; one boolean per neighbourhood.

Derived on every read, never stored: the stage of a card, whether it says Met or Introduced, the weekly
counts, whether the postcard shows. The portrait, fact and story are read from the cat's current approved
profile at the moment of the request, so a removed photo or a changed bio is gone from the card on the
next read. No Fieldbook table has a copy of a photo, a place, a coordinate or anything from a report.

Writes: the runtime database role has **no** insert, update or delete on any Fieldbook table. Stamps are
created only by a trigger on the care log table. Everything else goes through `api.*` functions that check
the caller's session, membership and role and take row locks. No function accepts a stage, a count or a
reviewer; the reviewer is whoever is signed in. `reviewer_id <> member_id` is also a table constraint, so
self-approval is impossible even for a bug running as the table owner.

What makes a card recompute, with no extra code path: voiding, restoring or correcting a care log;
removing or invalidating a stamp; rejecting, withdrawing or reopening; closing a request; merging two
profiles (requests are re-pointed, the two stamps fold into one, days are counted across both without
doubling); hiding a cat from the map; deleting a cat or a member (rows cascade).

## 6. Anti-gaming notes

| Risk | What stops it |
| --- | --- |
| Feeding more or more often to progress | Feeds never count. The repeat-feed warning is unchanged. |
| Visiting the same cat repeatedly | Only the first sighting does anything, once. |
| Making up a first sighting | It earns a private mark and nothing else: no standing, no authority, nothing shared. At most 8 new stamps per member per day (the care log itself is never blocked). The member can remove their own. Moderators see recent stamps, with a note when one member collects several in a day, and can invalidate one with a reason (audited). |
| Writing a request to reward yourself or a friend | Only moderators write requests; the writer can never pick it up; every request is in the audit log with its author. Writing and reviewing earn nothing. |
| Approving your own work | Refused in the function and by a table constraint. |
| Two moderators or two tabs approving at once | Row locks; one decision, one contribution. |
| Stacking several requests on one day | One effective day per member, cat and local date. |
| Backdating to fill three days | The time given must fall between picking the request up and now. A member can hold one request per cat and three in all. |
| Hoarding requests | Same limits, plus 12 claims and 12 answers an hour. A moderator can release someone's claim. |
| Double-submitting | One answer per request can be waiting or approved; a retry with the same request id returns the same row. |
| Approaching a hidden or vulnerable cat | A cat kept off the map earns no stamp and cannot be the subject of an in-person check. Its card, if one already exists, never animates. |
| Chasing a cat to complete a card | Two of the three request kinds can be done from home, and the card says so. No request text may ask anyone to look for, follow or handle a cat (moderator guidance on the form; shared-text guard on every field). |
| Celebrating during a concern | A save that opens a follow-up returns no stamp prompt. Fieldbook has no presence in the report screens. |
| Leaking a place or a report through a request | Request and answer text pass the same shared-text guard as every other shared field (no contact details, addresses, coordinates, links or accusations). Requests reference a cat by id and name only. |

Known residual risk: a moderator and a member acting together can approve a low-value request. The audit
trail, the weekly review of the aggregate counts and the fact that a completed card confers nothing but a
picture are the mitigations. This is stated here rather than engineered away.

## 7. Switches

- **Neighbourhood:** `neighbourhoods.fieldbook_enabled`, off by default, on for the fictional demo. A
  moderator turns it on or off from Requests → Review answers, with a reason; each change is audited.
- **Member:** "Hide Fieldbook" on the Fieldbook page. Per member, reversible.
- **Installation:** the environment setting `FIELDBOOK=0` (read by `src/server/features.ts`) makes the
  Fieldbook pages show the "switched off" state for everyone. Integration points outside the Fieldbook
  screens should check the same setting.
- When either is off: no card, link, prompt or weekly count is returned by any reader (they return null or
  an empty list, never an error), so nothing renders. Care logging, requests, reviews and reports behave
  exactly as before. Records keep being kept, so switching back on shows the same cards.
- Helper requests are an ordinary coordination tool and stay available when Fieldbook is off. That is
  deliberate: it keeps care access identical between a care-only group and a Fieldbook group.
- Guests never hold cards and cannot call any writing function. They see a three-step sample that lives
  entirely in the browser and is labelled "Sample — not saved".

## 8. Wiring

Fieldbook owns its own screens (`/collection`, `/collection/[catId]`, `/tasks`, `/tasks/[id]`,
`/tasks/new`, `/tasks/review`). It touches the rest of the app at five points, each one reader call:

| Where | Call | Renders |
| --- | --- | --- |
| After a care save, same transaction | `newStampsForLogs(tx, logIds, { concern })` | `<StampToasts stamps={…} />` |
| The page a save redirects to | `freshStamp(tx, catId)` | `<StampToast catId name />` |
| A cat's profile | `cardSummary(tx, catId)` | a text link to `/collection/<catId>` |
| Home, expanded sheet | `yishunTogether(tx)` | `<YishunTogether data={…} place={…} />` |
| Moderation | `pendingReviewCount(tx)` | a link to `/tasks/review` |

Every reader returns null or an empty list when there is nothing to show, so the calling screen needs no
feature check of its own. Demo data comes from `seedFieldbook` in `scripts/lib/seed-fieldbook.ts`.

Cost, by design: one extra query in the Home transaction, one extra query in the care-save transaction,
a few index lookups inside the care-log trigger, no extra HTTP request, no polling, no inference call, no
image generation, no stored image. Measured figures are in `docs/evidence/release/fieldbook/`.

## 9. Limits and things not done

- The artwork is drawn for Yishun (the mark says "Yishun"). Another neighbourhood would see the same
  drawings; only the postcard and the weekly heading take the neighbourhood's name.
- The schema has no "archived" cat state. Merged cats and cats kept off the map are handled; there is
  nothing else to archive.
- "New this week" counts every request written after the cutoff. Requests have no urgency field, on
  purpose: urgent needs belong to follow-ups and reports, which Fieldbook does not read.
- The card is not available offline. When the device is offline the page says so and shows what was last
  loaded; an answer that fails to send stays in the form and can be sent again with the same request id.
- No push or email notification tells a member their answer was reviewed. They see it the next time they
  open the request or the card.
- Switching a neighbourhood on or off updates the neighbourhood row, which runs an older check that reads
  the database server's whole time-zone list. On a loaded Windows development machine that single update took
  several seconds in testing. It is not a Fieldbook query and it is not on any member's path.
- Bundle size and memory in a running browser were not measured (see the evidence folder for what was).

## 10. Is it worth keeping? An opt-in pilot

Nothing below has been run. No participant data exists. This is the plan to run **only** with the
agreement of the neighbourhood's caretakers and whoever is responsible for the deployment.

**Question.** Does a keepsake that responds only to independently confirmed help get more everyday
requests done, without increasing behaviour that is bad for cats or neighbours?

**Hypotheses.**

- H1. With Fieldbook on, a larger share of eligible requests reach "done and reviewed" within the week
  they are listed in.
- H2. New members offered Fieldbook make a first meaningful follow-up (an answer to a request, or resolving
  a follow-up) sooner.
- H3. 7-day and 28-day return among eligible new members is not lower, and may be higher.
- H4. Moderation time per completed request does not rise by more than moderators consider acceptable.
- H0 (the one that matters most). None of the guardrail measures below gets worse.

**Design.** Care access is identical in both arms: the same map, logs, requests, reviews and reports.
Only the cards, the first-hello prompt and the weekly sentence differ, controlled by the neighbourhood
switch. Assign **whole neighbourhoods** where more than one is available, because the weekly list is
shared and would spill between members of one neighbourhood. With a single small group, run it as a
before/after description (for example four weeks off, four weeks on), label every result *descriptive*,
and claim no effect. Participation is opt-in; any member can hide Fieldbook at any time and stays in the
care-only experience with nothing lost.

**Measures** (all aggregate; `api.helper_task_metrics` already returns the first group):

| Measure | Definition |
| --- | --- |
| Reviewed completion | unique requests done and independently reviewed ÷ eligible requests posted, per week |
| Time to done | median hours from posting to an approved answer |
| Time to first meaningful follow-up | per new member, days from joining to their first approved answer or resolved follow-up |
| Return | share of eligible new members active on day 7 and on day 28 |
| Moderation effort | review decisions per completed request, and moderators' own estimate of minutes per request (asked, not tracked) |

**Guardrails** (a rise in any of these is a reason to pause, whatever the measures above say):

- duplicate submissions and answers sent back
- approvals withdrawn, and stamps removed or invalidated (unconfirmed observations)
- repeat-feed warnings shown, and feeds logged anyway
- shared text refused for containing a place, an address or coordinates
- reports of disruptive behaviour around cats or people, as told to moderators

**Privacy of the monitoring.** Counts only, per neighbourhood and week. No coordinates, zones, evidence,
names, user ids, request text, answers or notes leave the database for analysis. Report contents are never
read; only the fact that moderators raised a concern about the pilot is recorded, by hand.

**Stop rules.** Pause progression (switch the neighbourhood off; nothing is lost) and look into it if
there is a credible account of harm to a cat, of a neighbour being bothered, or of a place being disclosed
that can reasonably be linked to people trying to move a card. Resume only after the cause is understood.

**What would not count as success.** More uploads, more logs, more sightings or more time in the app.
None of these is the same as better care, and more feeding can be worse.

**Decision.** Keep Fieldbook if reviewed completion improves or holds, guardrails do not worsen, and
moderators say the reviewing is worth their time. Otherwise leave it switched off; the request and review
tools stand on their own.

Background reading used as context, not as evidence that this design works: Singapore AVS handbook for
cat caregiving; a randomised trial of financial and social incentives for physical activity whose effects
did not persist (BMJ 2016;355:i6270); a trial of social incentives and gamification (PubMed 31498375);
iNaturalist's approach to obscuring sensitive locations.

## 11. Tests

```
npx vitest run -c vitest.pure.config.mts tests/unit/fieldbook.test.ts
RANEW_TEST_DB=ranew_test_fb npx vitest run tests/db/fieldbook.test.ts
npx playwright test e2e/06-fieldbook.spec.ts        # written, not yet run
```

The database suite drives every rule as a signed-in person through the ordinary runtime role, against a
real PostgreSQL database. Results are summarised in `docs/evidence/release/fieldbook/test-summary.md`.

## 12. The guest game (Map & Collect round)

A guest has no account and belongs to no real neighbourhood, so none of the member rules above can run for
them. Migration `db/migrations/0010_guest_game.sql` gives guests their own, separate copy of the game inside
the fictional demo. The member tables are not touched by it.

| Rule | How it is enforced |
| --- | --- |
| A card appears only after a saved sighting | A database trigger on the guest's own direct sighting in the demo sandbox creates the "Met" card. Choosing a cat on Scan, a scan result, a sample or a photo creates nothing. A second sighting changes nothing. |
| One piece of help per cat per story day | `api.guest_task_attempt` records at most one credit per cat per simulated story day; a second task that day is refused with `done_today`. |
| Three stages | One credit gives Helping Hand; credits on three different story days give Neighbourhood Friend. The stage is computed in the database from the credits; nothing sent by the browser is trusted. |
| A task is a question, not a button | Each task shows fictional notes and asks for a judgement. The answer is checked on the server against a key the browser never receives. A wrong answer earns nothing, explains why, and can be tried again. |
| The review is acted out, and says so | After a right answer the screen shows "Simulated review" by "Mei, demo moderator (simulated)". No person reviewed anything and the screen says that in a real neighbourhood a different person would. |
| Story days are simulated | "Go to story day N (simulated)" moves that guest's own story clock, up to day 30. It is not a timer and nothing is lost by waiting. |
| Kept, then deleted | Progress is stored for that guest session for up to seven days (`GUEST_TTL_HOURS`, capped at 168) and removed with it. "Start again" and "Leave the demo" on Profile each ask first. |
| No bleed | Every guest row is keyed to the guest's own session. Another guest, and every member, sees none of it; a member who opens a guest help address is sent to the member page. Guest sightings, credits and reviews never count towards member cards, requests, the weekly list or the shared record. |
| Scanning as a guest | "Try a sample" runs the real matcher on prepared photos the matcher was never shown (two known cats, an unknown cat, a look-alike, a photo with no cat). "Scan a photo" matches the guest's own upload against the demo cats only; the photo is not stored. Limits: `GUEST_SCAN_PER_10MIN` (6), `GUEST_SCAN_PER_DAY` (30), `GUEST_SCAN_SHARED_PER_MIN` (20), one at a time; `GUEST_SCAN=0` switches guest uploads off and the screen says so instead of showing a result. The first encounter from Home is scripted and labelled "Scripted sample · not a recognition result". |

Tests: `tests/db/guest-game.test.ts`, `tests/db/guest-scan.test.ts`, `tests/db/guest.test.ts`,
`tests/unit/guest-game.test.ts`, and the browser acceptance run `npm run test:guest`
(`e2e/10-guest-game.spec.ts`).

Known limits: each guest scan leaves a rate-limit timestamp and a content-free run record;
`api.guest_scan_admit` takes no lock, so with several server processes the limits can be exceeded slightly;
no person outside the team has played it.
