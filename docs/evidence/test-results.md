# Test results

## Yishun release: last full run (25 December 2026)

`npm run verify` on commit `178f43a`, development laptop (Windows 11, x64, Node 24), result **PASSED**. The
machine-readable record is `docs/evidence/release/verify.json`; per-test outcomes are in
`docs/evidence/e2e-summary.json`.

| Step | Result |
|---|---|
| Types, lint | no errors, no warnings |
| Unit tests | 225 passed, 0 failed, 0 skipped |
| Database tests through the runtime role | 136 passed, 0 failed, 0 skipped |
| Team photo and map asset checks | passed |
| Recognition record check | passed. **This means the record is consistent and the app claims no more than was measured; the recognition targets themselves were missed** (`docs/evidence/reid/report.md`) |
| Production build, bundle scan for secrets and server code | passed |
| Browser tests on the production build with real local models | 85 passed, 0 failed, 0 skipped, no retries: 78 in Chromium (Pixel 7 profile), 7 in WebKit (iPhone 14 profile) |
| Release checklist check | 94 rows: 82 Passed, 1 Experimental, 6 Unverified, 5 Blocked, 0 Failed |

The run before this one failed, and is worth recording: one Chromium test failed at 320 px wide (the page title
had been removed while a sheet was open), so the seven WebKit tests did not run, and the checklist check
reported nine rows as unproven. The title was restored for screen readers and the whole command was run again.

Run separately: core flows with `FIELDBOOK=0` (43 passed, plus a check that the game was really off), and a
10-visitor, 10-minute load test (`docs/evidence/release/infra/loadtest-local-x64/loadtest.md`).

Not run for this release: a clean install from a fresh checkout, the optional writing-help browser pass
(`AI_WRITING=1`), anything on a phone, on ARM64 or on a hosted server, and anything with real users.

## Original build (kept as written)

What was actually run on the final code, on 24 December 2026, on one Windows 11 development laptop (12 logical
cores, 16 GB, shared with other programs that were using most of the memory). Nothing here was run on a
phone, on a hosted server or by another person.

## Final results

| Check | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | No errors |
| Lint | `npm run lint` | No errors, no warnings |
| Unit tests | `npm test` (unit part) | **65 passed**, 0 failed, in 4 files |
| Database tests (real PostgreSQL, ordinary user credentials) | `npm test` (database part) | **64 passed**, 0 failed, in 2 files |
| Production build | `npm run build` | Succeeded |
| Secrets in browser code | `npm run scan:bundle` | 37 browser-reachable files, 936 kB; 7 secret values and 14 markers looked for; **nothing found** |
| Browser tests, Chromium (Pixel 7 emulation) | `npm run test:e2e` | **43 passed**, 0 failed, 0 retried |
| Browser tests, WebKit (iPhone 14 emulation), subset | same command | **5 passed**, 0 failed, 0 retried |
| Clean install | fresh clone → `npm ci` → setup → seed → typecheck → lint → tests → build | **Passed** — every step exited 0 in a fresh clone (432 packages installed; 5 migrations; demo seeded; 129 tests passed; build and bundle scan clean). Details below |

Total: 129 unit and database tests, 48 browser tests. The browser run took 15.2 minutes. Every browser test,
with its duration and the notes it recorded, is in [`e2e-summary.json`](e2e-summary.json). The raw Playwright
report is not kept in the repository because it embeds this machine's file paths.

### Unit and database tests by file

| File | Tests | What it covers | Models |
|---|---|---|---|
| `tests/unit/status.test.ts` | 12 | Status engine: local midnight, daylight-saving zones, the not-seen window, order of reasons, future-dated events | none |
| `tests/unit/smartlog.test.ts` | 13 | Sentence rules (negation, plans, amounts, conflicting names) and voice name correction | none |
| `tests/unit/ai-guards.test.ts` | 31 | What happens when a model is off, slow, malformed or adds unsupported words | **stub** — a fake worker returns scripted answers |
| `tests/unit/images.test.ts` | 9 | Upload validation, re-encoding, EXIF/GPS/XMP removal | none |
| `tests/db/stage1.test.ts` | 24 | Sign-in sessions, care loop, follow-ups, row-level security across five roles and two neighbourhoods | none |
| `tests/db/stage3.test.ts` | 40 | Photos, reports, moderation, verification, merge, storage access, rate limits, sweep, shared-text guard | none |

The database tests connect as the same least-privilege role the web app uses and build their database from
the migrations on every run.

### Browser tests by file

| File | Chromium | WebKit | What it covers |
|---|---|---|---|
| `e2e/01-core.spec.ts` | 13 | 3 | Sign-up, invite, recovery, sign-in/out, Today, cats, logging, two sessions updating, follow-ups, session expiry |
| `e2e/02-ai.spec.ts` | 11 | — | Identify, voice, smart log, daily summary, bio — against the **real** local models |
| `e2e/03-community.spec.ts` | 9 | — | Photo sharing, captions, flags, private reports, moderator queue, verification, merge |
| `e2e/04-quality.spec.ts` | 9 | 2 | axe scan of 19 screens, tap-target sizes, five viewport widths, keyboard, reduced motion, screenshots |
| `e2e/05-compare.spec.ts` | 1 | — | The same four tasks by buttons and by smart entry, with taps and characters counted |

The browser suite runs against the production build (`next build`, then `next start`), its own database and
storage folder, and the real inference worker.

### Clean install

A fresh `git clone` of the final code commit into an empty temporary folder, then, in order: `npm ci` →
`npm run setup` → `npm run db:seed` → `npm run typecheck` → `npm run lint` → `npm test` → `npm run build` →
`npm run scan:bundle`. All eight exited 0.

Two limits on what that proves. The AI model files (about 940 MB) were **not** downloaded again: the clone was
pointed at the models already on this machine, so `npm run models:pull` from nothing was not re-checked. And
the browser suite was not re-run in the clone. Same machine, same Node version (24), same operating system.

## What a pass does and does not mean

- **AI tests accept the fallback.** The summary, bio, caption and report-wording tests pass whether the
  model's text or the labelled plain version appears, because both are designed behaviour. Each records which
  one it saw. In the final run: summary — model; bio — model; captions — fallback; report wording — model.
  In the previous full run the summary and the bio were both fallbacks. See
  [`model-evaluation.md`](model-evaluation.md) §6.
- **Voice and Identify tests may retry.** They tap "try again" up to three times when a model is still loading
  or the server is busy, and record the attempts. In the final run every one succeeded on the first attempt.
  In an earlier run that day, one Identify request needed a retry under load.
- **The voice test does not require a correct transcript.** It requires that speech becomes editable text, that
  a name correction is announced, and that a draft can be made from it. The transcript in the final run had the
  amount wrong; it is recorded, not hidden.
- **The failure-path tests use a stub.** "Model off", "model too slow", "model returns rubbish" are simulated
  by a fake worker in `tests/unit/ai-guards.test.ts`, not by breaking the real one.
- **WebKit is a subset** (core loop, sign-out, session expiry, keyboard, reduced motion) on Playwright's WebKit
  build for Windows, which is not Safari on an iPhone. On WebKit the keyboard test focuses the skip link
  directly instead of pressing Tab, because Safari's default is to skip links when tabbing.
- **axe finds only what a machine can find.** Zero violations on 19 screens is not a WCAG audit. No screen
  reader was used. See [`accessibility.md`](accessibility.md).
- **The entry comparison counts a script's taps.** No person was timed.

## Runs that failed on the way here

Kept because the fixes came from them. All on the same day.

| Run | Result | What failed, and what changed |
|---|---|---|
| First full browser run | 33 of 41 passed | Search and filter overwrote each other; like counts stale for the other viewer's test; a cold speech model timed out; screenshots caught loading skeletons; filter chips ran off a 320 px screen. Fixed in the app (and the screenshot wait fixed in the tests) |
| Second | 41 of 42 Chromium | The new sign-up test's own selector matched a hidden element. Test fixed |
| Third | 40 of 42 Chromium | Same selector; and Identify reported "unavailable" for one photo while another heavy job was running. Models now preload, the limit is 40 s, and the test retries like a person would |
| Fourth | 46 of 47 (Chromium 42/42, WebKit 4/5) | The keyboard test pressed Tab on WebKit, which skips links by default. Test changed as described above |
| Unit tests before the final run | 127 of 128 | The new voice name correction turned "gingery" into "Ginger". Narrowed to same-length one-letter swaps; test extended |
| **Final** | **48 of 48; 129 of 129** | — |

Also during the build: the test runner once hung for six minutes because a PostgreSQL worker process left over
from a force-stopped test server was holding the port. The launcher now detects and clears that; see
[`build-record.md`](build-record.md).

## Checked by hand, not by a test

| What | How | Result |
|---|---|---|
| Demo reset refuses outside demo mode | `DEMO_MODE=0 npx tsx scripts/seed.ts --reset` | Refused: "Demo seed/reset only runs with DEMO_MODE=1.", exit 1 |
| The app in four roles | Built-in browser at phone width, signed in as a new neighbour, a caretaker and a moderator | Findings and fixes in [`review.md`](review.md) |
| Screenshots | Opened a sample at 320, 390 and 1280 px | Real content, no skeletons; full set in [`screenshots/`](screenshots/) |

## Not run

- Any real phone or tablet; Safari; Firefox.
- A screen reader; 200% zoom; forced-colours mode.
- The `Dockerfile` (no container runtime on this machine); any deployment.
- Load or concurrency beyond two browser sessions.
- Browser tests for: the offline banner and retry, back-button scroll restoration, the several-cats picker in
  Identify.
- An automated test of `npm run demo:reset` and of the moderator bootstrap script.
