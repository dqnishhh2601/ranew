# Ranew

**Neighbours caring for community cats, together.** A mobile-first web app where the people who look after a neighbourhood's free-roaming cats can see who has been fed, who hasn't been seen, and who needs a second look — with exact locations and welfare concerns kept to the people who should have them.

Built for ForgeHacks, December 2026 — AI for Social Good track.

> **Read this first.** All cats, people, logs and reports in the app are fictional demo data. Ranew has no real users and is **not deployed**; it runs on your own machine. The AI features are real (they run local open models) but small and slow on a laptop, and their measured accuracy is exploratory. One of them — a language-model check on smart-log drafts — was measured, found to make things worse, and switched off. What was and wasn't tested is listed in [`docs/evidence/`](docs/evidence/), and the open gaps are in [`docs/evidence/unresolved-risks.md`](docs/evidence/unresolved-risks.md).

## What it does

| | |
|---|---|
| **Map (Home)** | The street layout of Yishun with each cat's face in the **broad area where it was last seen**, never an exact spot. One "Needs help" filter with a count; a photo strip in the same order; one bottom sheet. Tap a cat: when it was last seen, last fed and by whom, and the one reason it needs a check. Feed or Sighting saves in two taps. A List view shows the same thing without the map. |
| **Guest demo** | "Continue as guest" opens the fictional Yishun record in one tap, with no account. A guest can try practice logs that only they can see and that are deleted when the guest session ends; they cannot upload, report, edit or moderate, and the database (not just the screen) enforces that. |
| **Needs help** | Fixed rules, the same on every screen: a check someone asked for, no confirmed sighting in 72 hours, or no feed logged by midday. Food left without seeing the cat never counts as a sighting. |
| **Follow-ups** | "She's limping" becomes an open item one neighbour can pick up ("I'll check"). The map sheet says who has it. |
| **Identify** | Find a cat by name or markings, or try matching a photo against the neighbourhood's own confirmed photos. **Photo matching is experimental**: tested once on 166 photographs of cats it had never seen, it missed three of its four release targets (it offered the true cat for 17 of 73 photos of known cats, and wrongly offered a match for 10 of 93 unknown cats). So the app offers a "possible match" only above a strict threshold, otherwise says "No clear match" and lists the nearest cats as "similar-looking, not a match" for a person to compare. Nothing is saved or linked until you confirm. Guests try it on prepared example photos; the matching runs for real. Results and limits: [`docs/evidence/reid/`](docs/evidence/reid/). |
| **Smart log** | Type or say "Fed Mochi half a can, she's limping" and get an editable draft, made by fixed rules. Speech is transcribed on the server. |
| **Fieldbook** | A private keepsake card for each cat you have met. It grows only when a moderator has asked for a small job and a *different* person confirms it was done. Ordinary feeding earns nothing; there are no points, streaks, rarity or leaderboards. A member can hide it; an operator can switch it off (`FIELDBOOK=0`) and care logging is unchanged. See [`docs/fieldbook.md`](docs/fieldbook.md). |
| **Photos** | A neighbourhood feed, or a cat's gallery only. Uploads are re-encoded with all metadata stripped; photos with a detected person are not shared; one flag hides a photo until a moderator looks. Whoever added a cat can adjust its portrait crop. |
| **Report a concern** | Private to the reporter and the neighbourhood's moderators. Ranew never contacts authorities. |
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

Open the app and tap **Continue as guest** to look around the fictional Yishun record.

For team testing there are six fictional accounts (Aisha: verified caretaker; Ben: new neighbour; Mei: moderator
and verified; Chitra, Devi, Omar: permission edge cases). They appear at `/demo-accounts` only when
`DEMO_PERSONA_LOGIN=1` is set; nothing links to that page and it does not exist otherwise.

`npm run demo:reset` puts the demo back to its starting state (only when `DEMO_MODE=1`, and only demo neighbourhoods). A timed walkthrough (2 min 30 s) is in [`docs/demo-sequence.md`](docs/demo-sequence.md).

Without the models the app still works: every AI feature falls back to its manual path and says so. `AI_PROVIDER=off` forces that.

### Other commands

| Command | What it does |
|---|---|
| `npm run verify` | **The one release check.** Types, lint, unit and database tests, photo and map checks, the recognition gates, a production build, the bundle scan and the browser tests. Writes `docs/evidence/release/verify.json` and fails if any step failed or did not run. |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript strict |
| `npm test` | Unit tests and database tests (real PostgreSQL, real row-level security, ordinary user credentials) |
| `npx playwright install chromium webkit` then `npm run build && npm run test:e2e` | Browser tests against a production build with its own freshly seeded database and real local models: the full suite on Chromium, then the `@webkit` subset on WebKit. `npm run e2e:summary` writes the result table to `docs/evidence/e2e-summary.json` |
| `npm run eval:identify` · `eval:smartlog` · `eval:aitext` · `eval:voice` | Model evaluations; results land in `docs/evidence/` |
| `npm run build && npm run start` | Production build and server |
| `npm run scan:bundle` | Checks everything the browser can download for secrets and server-only strings |
| `npm run oci:preflight -- <plan.json>` | Adds up a planned Oracle Always Free deployment against the monthly allowances and refuses if anything would be chargeable or unknown. See [`docs/deploy-oracle.md`](docs/deploy-oracle.md). |
| `npm run loadtest` | Ten simulated visitors for ten minutes against a running server; reports percentiles and errors |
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
| [`docs/design/home-decision.md`](docs/design/home-decision.md) | The two Home compositions that were built, side by side, and why one was kept |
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

Demo photographs are from Wikimedia Commons under CC0, CC BY and CC BY-SA licences; per-file credits are in [`assets/cats/ATTRIBUTION.md`](assets/cats/ATTRIBUTION.md). Three photographs (the welcome picture and the portraits used for Ginger, Oreo and Kopi) were supplied by the team; **the team must confirm it holds the rights before any public release** ([`assets/team/manifest.json`](assets/team/manifest.json)). The pictured animals illustrate fictional records: nothing in the app claims they are strays, live in Yishun, are lost or are unwell. The map is drawn from © OpenStreetMap contributors' data under the Open Database Licence. The heading typeface is Bricolage Grotesque (SIL Open Font Licence), served from this app. Models are Apache-2.0 / MIT open weights, downloaded unmodified. No licence has been chosen for the project's own code yet — that is a decision for the team.
