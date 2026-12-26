# Ranew

**Neighbours caring for community cats, together.** A mobile-first web app where the people who look after a neighbourhood's free-roaming cats can see who has been fed, who hasn't been seen, and who needs a second look — with exact locations and welfare concerns kept to the people who should have them.

Built for ForgeHacks, December 2026 — AI for Social Good track.

> **Read this first.** All cats, people, logs and reports in the app are fictional demo data. Ranew has no real users. A demo copy with the same fictional data runs at **https://ranew-cats.eastasia.cloudapp.azure.com** (the caretaker and moderator side is at `/demo-accounts`; the demo data is put back every night) (one small Azure for Students server, paid from student credit, so it will not stay up indefinitely); otherwise it runs on your own machine. The AI features are real (they run local open models) but small and slow on a laptop, and their measured accuracy is exploratory. One of them — a language-model check on smart-log drafts — was measured, found to make things worse, and switched off. What was and wasn't tested is listed in [`docs/evidence/`](docs/evidence/), and the open gaps are in [`docs/evidence/unresolved-risks.md`](docs/evidence/unresolved-risks.md).

## What it does

| | |
|---|---|
| **Map (Home)** | An illustrated Yishun drawn from real street geometry, with each cat's photo pin in the **broad area where it was last seen**, never an exact spot, and no street names. A gold rim is a cat; a red rim with a warning badge means a care need and nothing else; a small ink stamp marks a cat you have already met. One "Needs help" filter with a count, and one tray at the bottom: an invitation to a first sample encounter for a new guest, "Continue your collection" for a returning player. Tap a cat: when it was last seen, last fed and by whom, and the one reason it needs a check. Feed, Sighting or Report in two taps. A List view shows the same thing without the map. Navigation is Map, Collection, Scan, Community, Profile. |
| **Guest game** | "Play as guest" opens a fictional Yishun in one tap, with no account. The whole game is playable: a scripted first encounter (labelled as scripted), a saved sighting that creates a private "Met" card, then three short interactive tasks on three simulated story days that grow the card to "Helping Hand" and "Neighbourhood Friend". The review after each task is acted out and says so. Progress is kept on the server for that browser for up to seven days, can be reset or left with a confirmation, and never reaches a real neighbourhood, a member's cards or the shared record; the database enforces that, not just the screen. A guest can also scan their own photo against the demo cats only; the photo is not kept. |
| **Needs help** | Fixed rules, the same on every screen: a check someone asked for, no confirmed sighting in 72 hours, or no feed logged by midday. Food left without seeing the cat never counts as a sighting. |
| **Follow-ups** | "She's limping" becomes an open item one neighbour can pick up ("I'll check"). The map sheet says who has it. |
| **Scan** | Opens on the camera and photo choices, with finding a cat by name or markings as the alternative. A photo is matched on the server against the neighbourhood's own confirmed photos and shown beside up to three candidates with reference photos you can enlarge, and "None of these". Choosing which cat it is and saving a sighting are separate steps, and nothing is ever confirmed automatically. **Photo matching is experimental.** In two separate tests on cats it had never seen, the matcher that is switched on offered the right cat for 26 of 119 photos of known cats and wrongly offered a match for 12 of 129 unknown cats; the project's targets are 80% and 10%. A second round of seven experiments produced a candidate that ranks better before rejection but was not confirmed better on a fresh holdout, so it is not switched on. Results and limits: [`docs/evidence/reid-v2/report.md`](docs/evidence/reid-v2/report.md) and [`docs/evidence/reid/report.md`](docs/evidence/reid/report.md). |
| **Smart log** | Type or say "Fed Mochi half a can, she's limping" and get an editable draft, made by fixed rules. Speech is transcribed on the server. |
| **Collection** | A private card for each cat you have met, in three stages with their own artwork: Met, Helping Hand, Neighbourhood Friend. A member's card grows only when a moderator has asked for a small job and a *different* person confirms it was done, on three different days for the last stage. Ordinary feeding earns nothing; there are no points, streaks, rarity, percentages or leaderboards, and cats you have not met are never shown as targets. "All cats" is a separate directory. A member can switch to care-only mode; an operator can switch the game off (`FIELDBOOK=0`) and care logging is unchanged. See [`docs/fieldbook.md`](docs/fieldbook.md). |
| **Photos** | A neighbourhood feed, or a cat's gallery only. Uploads are re-encoded with all metadata stripped; photos with a detected person are not shared; one flag hides a photo until a moderator looks. Whoever added a cat can adjust its portrait crop. |
| **Report a concern** | From an account holder: private to the reporter and the neighbourhood's moderators. **A guest can report too, with no account**, in words only (no photo, no exact place). A guest's report is read by the neighbourhood's verified caretakers and moderators; a "possible abuse" report by moderators only. Ranew never contacts authorities. |
| **Neighbours' reports (caretakers)** | Verified caretakers see what visitors have reported, take a report ("I'll check"), go and look, and record what they found. The visitor is told each step on their own report page, in fixed sentences that never name the caretaker. Reports change nothing on the map and earn nothing in the game. Guests exist only in the fictional demo neighbourhood. |
| **Moderation** | Report workflow with reasons and audit, caretaker verification (no self-approval), photo review, duplicate merge, hiding a cat from the map, requests for help and their review. |
| **Writing help (off by default)** | A small language model can draft a bio, caption ideas or calmer report wording. It is switched off in the default profile (`AI_WRITING=0`) because, measured, it fell back about half the time and it is the largest memory cost on a small server. With it off, those screens use plain assembled text and say so. `AI_WRITING=1` turns it on. |

## Run it

Requirements: Node 24 (the only version it was built and tested on), npm, and a few GB of disk for dependencies and models. Tested on Windows 11 only. No Docker, no accounts, no API keys.

```bash
npm install
npm run setup          # writes local secrets, starts a bundled PostgreSQL, applies the migrations
npm run models:pull    # one-off, about 1 GB: the four local models. `npm run models:pull -- embed detect asr` skips the language model (about 190 MB)
npm run db:seed        # loads the fictional demo neighbourhood (uses the models to index the demo photos)
npm run dev            # http://localhost:3000  (app + database + inference worker)
```

Open the app and tap **Play as guest**. On the map, tap **Say hello** on the "Meet Ginger" invitation, then
**Yes, this is Ginger**, then **Confirm sighting**: that is the first card. **Help Ginger** opens the first of three
short tasks; each right answer shows a (labelled) simulated review and the card's new artwork, and **Go to story
day 2 (simulated)** moves the demo story on. The game is on unless `FIELDBOOK=0`; `GET /api/health` reports the
running build.

For team testing there are six fictional accounts (Aisha: verified caretaker; Ben: new neighbour; Mei: moderator
and verified; Chitra, Devi, Omar: permission edge cases). They appear at `/demo-accounts` only when
`DEMO_PERSONA_LOGIN=1` is set; nothing links to that page and it does not exist otherwise.

`npm run demo:reset` puts the demo back to its starting state (only when `DEMO_MODE=1`, and only demo neighbourhoods). A timed walkthrough (2 min 30 s) is in [`docs/demo-sequence.md`](docs/demo-sequence.md).

Without the models the app still works: every AI feature falls back to its manual path and says so. `AI_PROVIDER=off` forces that.

### Other commands

| Command | What it does |
|---|---|
| `npm run verify` | **The one release check.** Types, lint, unit and database tests, photo and map checks, the recognition gates, a production build, the bundle scan, the browser tests in two engines and the switched-off regression. Writes `docs/evidence/release/verify.json` and fails if any step failed or did not run. |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript strict |
| `npm test` | Unit tests and database tests (real PostgreSQL, real row-level security, ordinary user credentials) |
| `npx playwright install chromium webkit` then `npm run build && npm run test:e2e` | Browser tests against a production build with its own freshly seeded database and real local models: the full suite on Chromium, then the `@webkit` subset on WebKit. `npm run e2e:summary` writes the result table to `docs/evidence/e2e-summary.json` |
| `npm run eval:identify` · `eval:smartlog` · `eval:aitext` · `eval:voice` | Model evaluations; results land in `docs/evidence/` |
| `npm run build && npm run start` | Production build and server |
| `npm run scan:bundle` | Checks everything the browser can download for secrets and server-only strings |
| `npm run oci:preflight -- <plan.json>` | Adds up a planned Oracle Always Free deployment against the monthly allowances and refuses if anything would be chargeable or unknown. See [`docs/deploy-oracle.md`](docs/deploy-oracle.md). |
| `npm run loadtest` | Ten simulated visitors for ten minutes against a running server; reports percentiles and errors |
| `npm run load` | The fuller load run: 30+ warm scans, then ten visitors for ten minutes with paired guest and caretaker scans, memory sampled per service, checked against the three targets. `npm run load -- --smoke <url>` is a one-minute wiring check and is never performance evidence |
| `npm run test:guest` | Guest acceptance from an empty browser: first encounter, sighting, three tasks, all three card stages, persistence, isolation, reset and leave |
| `npm run test:e2e:off` | The switched-off regression, also the last browser step of `npm run verify`: entry, Home, core care and community again with `FIELDBOOK=0`, then guest uploads with `GUEST_SCAN=0`. Starts its own server; the normal preview is never switched off |
| `npm run eval:reid:v2` | Checks the second-round recognition code against the numbers the evaluation produced. Reproducing the whole evaluation is described in section 9 of `docs/evidence/reid-v2/report.md` |
| `npm run capture:after` | Walks the whole guest game against a running app and saves a screenshot at every step |
| `npm run map:fetch` · `map:build` | Rebuild the Yishun drawing from an OpenStreetMap extract |
| `npm run admin -- …` | Operator tasks: create a neighbourhood, issue an invite, appoint a moderator |

## How it is built

```
Browser ──HTTPS──▶ Next.js 16 (App Router, server components + server actions, strict TypeScript, Tailwind 4)
                     │  session cookie (HttpOnly) → token → set per transaction
                     ▼
                  PostgreSQL ── roles: ranew_app (every request, row-level security) · ranew_auth (sign-in only)
                     │           all privileged changes are SQL functions with their own checks and audit rows
                     ├── private file storage (opaque keys, served only through authenticated routes)
                     ▼
                  Inference worker (127.0.0.1 only, shared secret)
                     YOLOS-tiny detector → DINOv2-small embeddings · Whisper base.en · Qwen2.5-0.5B-Instruct
```

- **The database is the security boundary.** The web process connects as a role that can only do what the policies allow for the signed-in person. Author, neighbourhood, timestamps and status are stamped by triggers. Exact cat locations, report locations, embeddings and moderator notes are separate tables with their own rules. See [`docs/evidence/access-matrix.md`](docs/evidence/access-matrix.md).
- **AI proposes, people decide.** No model can write to the database; every AI output goes through a confirm step. Model text is accepted only if every content word traces back to supplied facts. Nothing a neighbour types, says or photographs leaves the server Ranew runs on.
- **Honest fallbacks.** Each AI feature has a non-AI path that is labelled as such, and tests for disabled, slow, failing and malformed model responses.

Where things are: `db/migrations/` (schema, security, functions) · `src/server/` (typed server boundary, validation, AI calls) · `src/lib/` (status engine, smart-log rules, text guard — pure and unit-tested) · `src/app/` (screens and routes) · `worker/` (models) · `tests/` · `e2e/` · `eval/` · `docs/`.

### Differences from the suggested stack

The brief suggested Supabase (Auth, Storage, pgvector). This machine had no Docker or Supabase CLI, so the build uses equivalents that run anywhere: PostgreSQL with the same row-level-security design, its own session auth, private disk storage behind authenticated routes, and exact vector search in SQL. The mapping back to Supabase is in [`docs/deployment.md`](docs/deployment.md); the reasoning is in [`docs/evidence/build-record.md`](docs/evidence/build-record.md).

## Evidence

| File | What it shows |
|---|---|
| [`docs/release-checklist.md`](docs/release-checklist.md) | **Start here.** Every release requirement → route, files, test command, actual result, evidence, status (Passed / Failed / Blocked / Unverified / Experimental) |
| [`docs/evidence/v3/README.md`](docs/evidence/v3/README.md) | **The Map & Collect round.** Verdicts, requirement ledger, before and after screenshots, the three compared directions, the guest game, recognition round two, free-tier ledger and load |
| [`docs/evidence/reid-v2/report.md`](docs/evidence/reid-v2/report.md) | Recognition round two: audit, a fresh locked holdout, seven experiments, one frozen finalist, and why it is not switched on |
| [`docs/design/home-decision.md`](docs/design/home-decision.md) | The two Home compositions that were built in the previous round, side by side, and why one was kept |
| [`docs/evidence/reid/`](docs/evidence/reid/) | Recognition: dataset, split, frozen thresholds, results on unseen photos, failure cases, limits |
| [`docs/fieldbook.md`](docs/fieldbook.md) | Fieldbook rules as implemented, the safety reasoning, and the pilot plan (not started) |
| [`docs/deploy-oracle.md`](docs/deploy-oracle.md) | Oracle Always Free deployment: budget arithmetic, scripts, what has and has not been run |
| [`docs/design/human-test-protocol.md`](docs/design/human-test-protocol.md) | First-use test with real people: the plan. **Pending; no sessions run.** |
| [`docs/evidence/requirements-matrix.md`](docs/evidence/requirements-matrix.md) | The original build's requirements (before this release) → implementation → test → status |
| [`docs/evidence/test-results.md`](docs/evidence/test-results.md) | What was run, the counts, and which tests use real models versus a stub |
| [`docs/evidence/e2e-summary.json`](docs/evidence/e2e-summary.json) | Every browser test with its outcome, duration and the notes it recorded (for example the exact voice transcript) |
| [`docs/evidence/access-matrix.md`](docs/evidence/access-matrix.md) | Tables, roles, who can read and change what |
| [`docs/evidence/model-evaluation.md`](docs/evidence/model-evaluation.md) | Identify, smart log, voice and text-drafting measurements, with caveats |
| [`docs/evidence/accessibility.md`](docs/evidence/accessibility.md) | Automated and scripted accessibility checks, and what was not checked |
| [`docs/evidence/review.md`](docs/evidence/review.md) | Final review as four personas; the five biggest issues and what was done |
| [`docs/evidence/asset-attribution.md`](docs/evidence/asset-attribution.md) | Photo, model, font and icon licences |
| [`docs/evidence/build-record.md`](docs/evidence/build-record.md) | What existed before (nothing), decisions, and what changed after measuring |
| [`docs/evidence/unresolved-risks.md`](docs/evidence/unresolved-risks.md) | Everything not done or not verified |
| [`docs/evidence/screenshots/`](docs/evidence/screenshots/) | Main screens at 320, 390, 430, 768 and 1280 px |
| [`docs/impact-plan.md`](docs/impact-plan.md) | Impact hypotheses and an ethical pilot plan (not started) |
| [`docs/deployment.md`](docs/deployment.md) | Hosting requirements, health check, release and rollback steps |
| [`docs/demo-sequence.md`](docs/demo-sequence.md) | The 2 min 30 s demo, tap by tap, with timings |
| [`docs/submission/`](docs/submission/) | Submission text, pitch, timed video script and video checklist — drafts; nothing has been submitted, recorded or published |
| [`docs/assumptions.md`](docs/assumptions.md) | Where the brief was ambiguous and what was assumed |

## Licence and credits

Demo photographs are from Wikimedia Commons under CC0, CC BY and CC BY-SA licences; per-file credits are in [`assets/cats/ATTRIBUTION.md`](assets/cats/ATTRIBUTION.md). Three photographs (the welcome picture and the portraits used for Ginger, Oreo and Kopi) were supplied by the team; **the team must confirm it holds the rights before any public release** ([`assets/team/manifest.json`](assets/team/manifest.json)). The pictured animals illustrate fictional records: nothing in the app claims they are strays, live in Yishun, are lost or are unwell. The map is drawn from © OpenStreetMap contributors' data under the Open Database Licence. The heading typeface is Fredoka (SIL Open Font Licence), served from this app. Models are Apache-2.0 / MIT open weights, downloaded unmodified. No licence has been chosen for the project's own code yet — that is a decision for the team.
