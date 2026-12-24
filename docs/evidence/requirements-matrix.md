# Requirements-to-test matrix

**Status key** — **Done**: implemented and covered by a test that ran and passed (counts and commands in [`test-results.md`](test-results.md)). **Done, real model**: the passing test exercised the real local model. **Partial**: works, with a stated gap. **Not done**: disclosed, with the smallest next step.

Test references: `db1` = `tests/db/stage1.test.ts`, `db3` = `tests/db/stage3.test.ts`, `unit/…` = `tests/unit/…`, `e2e1–4` = `e2e/01-core`, `02-ai`, `03-community`, `04-quality`.

## Foundations and data contracts

| Requirement | Where | Evidence | Status |
|---|---|---|---|
| Next.js App Router, strict TypeScript, Tailwind | `src/app`, `tsconfig.json` | `npm run typecheck`, `npm run build` | Done |
| PostgreSQL with RLS, SQL migrations | `db/migrations/0001–0005` | db1, db3 run on a database built from the migrations | Done |
| Supabase Auth, Storage, pgvector | Local equivalents | README "Differences from the suggested stack" | **Partial** — equivalents, not Supabase |
| Typed server boundary, schema validation | `src/app/actions`, `src/app/api`, zod schemas | unit + db + e2e | Done |
| Users, safe display name, private email | `auth.users`, `profiles` | db1 "private tables are unreachable" | Done |
| One active membership per user | unique index `memberships_one_active` | db1 (membership tests) | Done |
| Role, independent verification state, requests, audit | `memberships`, `verification_requests`, `audit_events` | db3 verification tests | Done |
| Cats: neighbourhood, aliases, zone, coat, markings, age + as-of, sterilised yes/no/unknown, facts, bio, portrait, active/merged | `cats` | db1, e2e1 | Done |
| Separate restricted table for exact location | `cat_locations` | db1 + db3 "exact cat location…", e2e1 "exact spots" | Done |
| Care logs: one row per action, grouped transactionally, idempotent per author/request/action | `care_logs`, `logCare` | db1 "a retry and a concurrent double tap…", e2e1 "double tap" | Done |
| Corrections and voids with audit history | `care_log_revisions` | db1 "correction keeps history…", "voiding recomputes status" | Done |
| Follow-ups separate from reports; open/claimed/resolved | `follow_ups`, `follow_up_events` | db1 follow-up tests, e2e1 "a follow-up is claimed once" | Done |
| Photos, likes unique per user, embeddings with model version and state | `photos`, `photo_likes`, `photo_embeddings` | db3 photo tests | Done |
| Reports with separate location, history, reporter updates, moderator notes, evidence | `reports` + five tables | db3 | Done |
| Merge records, privileged-action audit | `cat_merges`, `audit_events` | db3 merge + audit tests | Done |
| Foreign keys prevent cross-neighbourhood links | composite FKs `(id, neighbourhood_id)` | db3 "refuses a cat from another neighbourhood" | Done |
| Server-derived identity and timestamps | `app.stamp()` triggers | db1 "identity, neighbourhood and timestamps are derived by the server" | Done |
| Recoverable conflicts shown | version columns; "This report changed", stale-log message | db1 "a stale version is a recoverable conflict", db3 "two moderators acting at once" | Done |
| Orphaned uploads cleaned up | `src/server/housekeeping.ts`, `auth.purge_expired()`; db3 "the sweep deletes stored files the database no longer knows about, but never a fresh upload" | Done |

## Permission boundaries

| Requirement | Evidence | Status |
|---|---|---|
| Sign-in required for every content route, object and action | e2e1 "signed-out visitors…", db1 "a signed-out connection as the runtime role reads nothing" | Done |
| Sign-up, sign-in, sign-out, recovery, session expiry | e2e1 "a new neighbour signs up, joins with an invite code, and can recover a forgotten password"; "a session that ends keeps the draft…"; "signing out clears access…"; db1 "demo sign-in is a demo-only door" | Done — recovery mail goes to a local outbox file, not an email provider |
| Join one neighbourhood through a validated invite | `api.join_with_invite` (hashed codes, rate-limited); same e2e1 sign-up test (wrong code refused, right code joins) | Done |
| Frictionless demo login through real authentication | Demo buttons create a normal session (`DEMO_MODE=1` only) | Done (every e2e test signs in this way) |
| No client-chosen roles or self-verification | db3 "nobody can grant it to themselves…", db1 "columns outside the grant cannot be written" | Done |
| Moderators bootstrapped by a documented trusted procedure | `npm run admin -- moderator <email>` (`docs/deployment.md`) | Done (script); not covered by a test |
| Enforcement at database and storage layers; deny by default | db1 + db3 with ordinary credentials; `/api/media`, `/api/evidence` | Done |
| Privileged functions restricted, fixed search paths, caller validated | `0003_api.sql` (`security definer`, `set search_path`), db1 "the runtime role really is unprivileged" | Done |
| No unrestricted service key for user queries | The web process has no admin connection | Done |
| Fresh membership/verification check on sensitive reads | Checked per transaction in SQL; db3 "revocation removes access at once", e2e3 verification test | Done |
| No shared caching of private responses | `Cache-Control: private, no-store` on pages and media; e2e1 "signing out clears access, including the back button and cached images" | Done |
| Shared content: active members of that neighbourhood only | db1 "a member of another neighbourhood cannot read or write here", e2e1 "another neighbourhood cannot open…" | Done |
| Exact cat location: verified only; moderator alone is not enough | db1, db3, e2e1 (Ben and Devi) | Done |
| Reports and evidence: reporter + same-neighbourhood moderators | db3 five-role tests, e2e3 "moderators: unverified sees…" | Done |
| Precise incident location: report access AND verified; warn before entering | db3, e2e3; warning text on the form | Done |
| Verification, merging, status changes: same-neighbourhood moderators, no self-approval, audited | db3 | Done |
| Embeddings, drafts, temporary uploads restricted | db3 "embeddings are never readable", "refuses evidence that someone else uploaded" | Done |
| Private storage, opaque keys, authenticated proxy | unit/images "keys are opaque…", "is outside any publicly served folder"; db3 "evidence bytes are reachable only through the access-checked lookup" | Done |
| Reports absent from summaries, feeds, counts, matching | db3 "reports never appear in shared counts or metrics", "preview has no confidential totals" | Done |
| Block coordinates, addresses, accusations, contact details in shared text, including direct writes | db1 "shared notes refuse…on every write path", db3 caption + reporter-update tests; e2e3 unsafe caption | Done |
| Photo review for landmarks, faces, identifiers; hold questionable submissions | Owner confirmation required; person detection refuses the upload; one flag holds it (db3, e2e3) | **Partial** — no in-app crop tool (remove and re-upload instead) |
| Images: validate type, size, pixels; re-encode; strip EXIF/GPS/XMP; real GPS fixture | unit/images (9 tests) | Done |
| Temporary images and voice discarded promptly | Identify uploads expire in 60 min and are swept (db3 sweep test); audio is never written to disk | Done |
| Rate-limit uploads, AI and sensitive actions | `api.rate_check` at every such call; db3 "rate limits are per person and per action, enforced in the database" | Done — the limiter itself is tested; not every call site is individually asserted |
| Never log raw sensitive inputs | `ai_runs` stores task/model/latency/outcome only; no request logging of bodies | Done (by inspection) |
| Secret-free environment example | `.env.example`; `npm run scan:bundle` | Done |

## Design

| Requirement | Evidence | Status |
|---|---|---|
| Warm field-guide look; cream, apricot, cocoa, deeper orange, sage | `src/app/globals.css`; screenshots | Done |
| Bottom navigation Home / Cats / Add / Photos / Me; Add opens identify or create | `Nav.tsx`, `/add`; e2e4 visits each | Done |
| Log care from Home and profiles; Report concern on profile and Home; My reports and moderation under Me | e2e1, e2e3 | Done |
| Back navigation, search and scroll position preserved | Search and filter live in the URL (`CatFilters`) | **Partial** — not asserted by a test |
| 48 px touch targets, ≥16 px form text | e2e4 "controls are large enough to tap…" | See `accessibility.md` |
| WCAG AA contrast, names, alt text | e2e4 axe scan | See `accessibility.md` |
| Keyboard support, visible focus, reduced motion | e2e4 keyboard and reduced-motion tests | See `accessibility.md` |
| Responsive at 320, 390, 430, tablet, desktop | e2e4 layout tests; screenshots | See `accessibility.md` |
| Loading, empty, denied, offline, error, retry, cancel, success states | Present on each form; e2e covers denied (mic), error (bad file), empty/no-result, success, session-expired | **Partial** — offline banner and retry not covered by a browser test |
| Drafts kept in memory on failure; no sensitive drafts in persistent storage | e2e1 "a session that ends keeps the draft on screen"; no `localStorage` use in `src/` | Done |
| Never show "saved" before the server acknowledges | Success notices come from the post-save redirect | Done |

## Stage 1

| Requirement | Evidence | Status |
|---|---|---|
| Home: Today, attention first with reasons, recent activity | e2e1 "Today shows the seeded picture" | Done |
| Never implies a missing log means hunger | Wording: "No feeding logged today" | Done |
| Cats: searchable two-column grid, aliases/coat/markings, status filter, empty and no-result states | e2e1 "search and filters narrow the cat grid" | Done |
| Profile: details, history, gallery, follow-ups, Report concern, sticky Log care, unknowns shown honestly | e2e1, e2e3 | Done |
| Log care: five actions, time, amount, note, sighting, grooming/vet detail, multi-action, review, cancel | e2e1; db1 | Done |
| A common feeding in three taps, no typing | e2e1 "Ben logs a feed in three taps" (card → amount → Save; two taps without an amount) | Done |
| Recent similar events shown; separate events allowed | e2e1 "a second feeding soon after a neighbour's shows a warning first"; db1 "a genuinely separate event…" | Done |
| Retries and double taps never duplicate | db1, e2e1 | Done |
| "I'll check"; second neighbour sees it; release, resolve, reopen; a feeding never resolves it | db1 (four tests), e2e1 | Done |
| Single status engine; UTC storage; local day boundary; 72 h; ordering of reasons; distinct counts | unit/status (12 tests), db1 status tests | Done |
| Recompute on corrections, midnight, focus and new activity | unit/status midnight test; db1; `LiveRefresh` | Done |
| Second open session refreshes within five seconds | e2e1 (asserted with a 5 s limit), db1 revision test | Done |
| Six seeded fictional cats with the fixture histories | `scripts/seed.ts`; db1 "matches the fixture table"; e2e1 | Done |
| Gate 1 | db1 (23 tests) + e2e1 | Done |

## Stage 2

| Requirement | Evidence | Status |
|---|---|---|
| Real inference with timeouts, bounded retries, input limits, typed validation, manual fallback | `src/server/ai/worker.ts`; unit/ai-guards (stub worker for failure modes); e2e2 (real models) | Done |
| Model versions, latency, limitations recorded | `model-evaluation.md`, `ai_runs` | Done |
| Nothing sent to external models | No external AI endpoint exists in the code | Done |
| Identify: photo or upload, preview, retake, skip | e2e2 identify tests | Done, real model |
| Identify: crop | Automatic crop to the detected cat; choose among cats when several are found | **Partial** — no freehand crop |
| Identify: real encoder, cosine similarity, neighbourhood-only references, per-cat aggregation, up to three candidates with reference photos | `api.match_refs`; unit/ai-guards ranking tests; e2e2 | Done, real model |
| Uncertainty wording; no forced choice; "None of these"; manual search; create new | e2e2 "identify: a held-out photo of Kopi…" | Done |
| Confirm before linking; saving the image is a separate question | e2e2 | Done |
| No cat, multiple cats, non-photo handled | e2e2 "a photo with no cat…", "a file that is not a photo…"; multiple-cat picker | **Partial** — the multiple-cat picker has no browser test |
| Smart log: voice with permission, stop, cancel, server-side transcription, editable transcript | e2e2 "voice: a spoken note is transcribed…" (records the exact transcript, attempts and whether a draft followed); unit/smartlog name-correction tests; `voice-eval.json` | Done, real model — the model mis-hears the cat's name; the app corrects it visibly. One synthetic voice only; see `model-evaluation.md` |
| Text and buttons when voice is unavailable | e2e2 "microphone denied…" | Done |
| Parse into cat, actions, amount, time, sighting, observation, possible concern; editable | unit/smartlog, e2e2 | Done — **by fixed rules, not a language model** (the model was measured, made drafts worse, and is off; `model-evaluation.md` §2) |
| Headline example; negation and plans not recorded; conflicting names asked | unit/smartlog, unit/ai-guards, e2e2 (three tests) | Done |
| Separate follow-up offered, never automatic; no diagnosis | e2e2 "…with the concern offered separately" | Done |
| Daily summary grounded in engine facts, bound to cat ids and reason codes, fallback, cache per revision | unit/ai-guards summary tests (stub), e2e2 "daily summary…" (real model or labelled fallback — which one ran is recorded) | Done |
| Character bio from approved facts, traceable, preview/edit/approve, invented traits rejected | unit/ai-guards bio tests, e2e2 "character bio…", `aitext-eval.json` | Done — the model's text passes the check for only some cats; otherwise a labelled plain version (rates in `model-evaluation.md` §4) |
| Evaluation: fixture manifest, known/unknown/lookalike, baseline, top-1/top-3, denominators, failures, latency | `eval/identify.ts`, `identify-eval.json` | Done — labelled exploratory |
| ≥20 annotated phrases; false actions reported | `eval/smartlog-phrases.json` (40), `smartlog-eval*.json` | Done |
| Compare button entry and smart entry on the same tasks | e2e5 "the same four tasks by buttons and by smart entry" performs both in the running app and counts taps and typed characters; table in `model-evaluation.md` §5 | **Partial** — interactions counted by a script; no person was timed |
| Gate 2: providers disabled, malformed output, timeouts, mic denied | unit/ai-guards (stub), e2e2 | Done |
| Gate 2: camera denied | Identify uses the system photo picker, which has no permission prompt to deny; the "choose a photo" path is the fallback | **Not applicable as written** — disclosed |

## Stage 3

| Requirement | Evidence | Status |
|---|---|---|
| Photo feed: neighbourhood-only, caption, author, time, like/unlike, owner removal | db3, e2e3 "photos: share with a reviewed caption…" | Done |
| AI-suggested captions, editable, labelled by source | e2e3 "photos: AI-suggested captions…" | Done (model or template — recorded) |
| Explicit choice of gallery or feed | e2e3 "photos: gallery-only sharing…" | Done |
| Matching uploads and evidence kept out of the feed | Database check constraint; db3 | Done |
| Flag/hide and moderator removal | db3, e2e3 "one flag hides a photo…" | Done |
| Report: types, optional cat, description, sanitised photo, time (optional), area, protected precise location, urgency, who can see it, not-an-emergency-service notice | e2e3 "report: wording help…" | Done |
| Report helper: neutral draft, original preserved, both shown, person chooses; fallback | unit/ai-guards, e2e3 | Done (model or template — recorded) |
| Persist once; private receipt; My reports | db3 "…once, even when retried", e2e3 | Done |
| Moderator queue: urgency, age, filters, detail | e2e3 | Done |
| New → Reviewing → Referred → Closed, reopen; reason required; referral confirmed by a person | db3 (five tests), e2e3 | Done |
| Internal notes separate from reporter updates; audit; concurrent edits | db3, e2e3 "the reporter sees status and updates, never notes or reasons" | Done |
| Verification: request, approve, reject, revoke with reason; revocation immediate on an open profile | db3, e2e3 "verification: requested, approved…then withdrawn" | Done |
| Merge: compare, choose canonical and fields, preview counts, atomic, redirects, rollback | db3 (five tests), e2e3 "merge duplicates…" | Done |
| Gate 3: five roles in separate sessions; direct database policy tests | db3 (38 tests), e2e3 | Done |
| Confidential content never alters shared AI output | Reports are not an input to any AI call; db3 "reports never appear…" | Done |

## Final review and delivery

| Requirement | Evidence | Status |
|---|---|---|
| Review as four personas; five biggest issues fixed and retested | [`review.md`](review.md) | Done |
| Visual pass at 320/390/430/tablet/desktop; Chromium and WebKit | e2e4, screenshots; WebKit subset | See `accessibility.md` |
| Physical-device testing | — | **Not done** — emulation only |
| Clean install | Fresh clone of the repository → `npm ci` → setup → migrate + seed → typecheck → tests; see `test-results.md` | Done — all steps exited 0; the model files were reused rather than downloaded again, and the browser suite was not re-run in the clone |
| Migration + seed from an empty database | Every e2e run and every `npm test` run builds its database from the migrations | Done |
| Lint, typecheck, unit, integration, RLS, storage, e2e, accessibility, production build | `test-results.md` | Done |
| Production build smoke test | The e2e suite runs against `next build` + `next start` | Done |
| Client bundle inspected for secrets | `npm run scan:bundle` | Done |
| Logout clears previous user's data | e2e1 "signing out clears access…" | Done |
| Demo reset restricted to demo environments | `scripts/seed.ts` refuses without `DEMO_MODE=1` (run by hand: "Demo seed/reset only runs with DEMO_MODE=1.", exit 1); only `is_demo` neighbourhoods are touched; demo sign-in refused without it (db1) | Done — the script's refusal was checked by hand, not by an automated test |
| Deployment configuration, health check, rollback | `docs/deployment.md`, `Dockerfile`, `/api/health` | **Partial** — Dockerfile never built; not deployed |
| Live URL | — | **None.** Not deployed |
| README, evidence folder, impact plan, submission folder, demo sequence | `README.md`, `docs/` | Done |
| Hackathon rules checked | — | **Not done** — the rules site refused automated access |
