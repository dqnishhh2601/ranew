# Schema and access matrix

Source of truth: `db/migrations/0001_tables.sql` (tables), `0002_security.sql` (roles, row-level security, column grants, triggers), `0003_api.sql` and `0004_metrics.sql` (the only functions that perform privileged changes). Every rule below is enforced in PostgreSQL, not only in the web code, and is exercised with ordinary user credentials in `tests/db/stage1.test.ts` and `tests/db/stage3.test.ts`.

## Added for the Yishun release

Migrations `0006` (map and guest), `0007` (Fieldbook), `0008` (guest Identify examples) and `0009` (reference
cap) add to what is below. The tests named here are in `tests/db/` and run through the runtime role.

| Who | Can | Cannot |
|---|---|---|
| **Guest** (one tap, no account; server-issued, expires, holds no membership) | Read the fictional Yishun demo: map by zone, cat profiles, feed. Save practice care logs that only that guest sees and that are deleted with the guest. Run Identify on three prepared example photos | Upload anything, report, attach evidence, add or edit a cat, like, flag, moderate, see exact spots, see another guest's practice logs, write anything another person sees, store an embedding. Refused by the database, not only by the screens (`guest.test.ts`) |
| **Any signed-in member** | See each cat's broad zone only: the map payload carries zone ids and names and no coordinate, even for a verified caretaker | Hide a cat or zone from the map (moderators only, with a reason, audited) |
| **Photo owner, the person who added the cat, or a moderator** | Set a portrait crop | Anyone else, a guest, or another neighbourhood's moderator is refused (`recognition.test.ts`) |
| **Matching** (`api.match_refs`) | Returns ids and scores for approved references in the caller's own neighbourhood, at most three per cat, one encoder version | Never returns a vector; nobody can read stored vectors directly |
| **Fieldbook** | A member sees only their own cards. Only a moderator posts a request; only a different person can approve an answer | No direct write to any Fieldbook table by the runtime role; nobody approves their own answer; no Fieldbook table has a column for a place, a coordinate or a report (`fieldbook.test.ts`) |

## Database roles

| Role | Used by | Can do |
|---|---|---|
| `ranew_app` | every signed-in request from the web app | Only what the policies and column grants below allow. Identity comes from the session token set per transaction (`app.uid()`), never from a value the client sends. |
| `ranew_auth` | sign-in, sign-up, session lookup, recovery, housekeeping | Execute `auth.*` functions only. Cannot read neighbourhood tables. |
| `ranew_owner` | migrations; owner of the `security definer` functions | Not a login role. The web process has no connection that can assume it. |
| PostgreSQL superuser | `scripts/*` on a trusted shell (setup, migrate, seed, admin) | Credentials live in `.env.admin.local`, which the web app never loads. |

There is no service key in the web process, so a bug in a page cannot bypass row-level security.

## Who can read and change what

"Member" means an **active** member of the same neighbourhood. "Verified" means a member whose verification is currently `verified`. A moderator who is not verified is treated as unverified for locations.

| Data (table) | Read | Create | Change | Notes |
|---|---|---|---|---|
| Neighbourhood, zones | Members | Operator script | Operator script | |
| Profiles (display name only) | Self; members of the same neighbourhood | At sign-up | Self | Email is in `auth.users`, never readable by `ranew_app`. |
| Memberships | Self; moderators of that neighbourhood | `api.join_with_invite` | Role: operator script only. Verification: `api.decide_verification` / `api.revoke_verification` | One active membership per person (`memberships_one_active` unique index). No direct `update` grant. |
| Invites | Nobody at runtime (stored as hashes) | Operator script | — | |
| Cats | Members | Members | Creator or moderator; merges via `api.merge_cats` | `unique (id, neighbourhood_id)` backs composite foreign keys, so a row can never point at another neighbourhood's cat. |
| **Exact cat location** (`cat_locations`) | **Verified only** | Verified only | Verified only | Separate table. Being a moderator is not enough. |
| Care logs | Members | Members (one row per action) | Author or moderator: correct, void, restore — each writes `care_log_revisions` | Idempotent per `(author, client request, action)`. Author, neighbourhood and `recorded_at` are stamped by trigger. |
| Follow-ups and their events | Members | Members | `api.follow_up_act` (claim / release / resolve / reopen) with row lock | Competing claims resolve to one assignee. |
| Photos | Members when `visibility = 'neighbourhood'`; owner for own private/held; moderators for held | Owner | Owner (caption, share, remove); moderators via `api.moderate_photo` | Bytes are in private storage under opaque keys, served only by `/api/media/[id]` after this same check. |
| Photo likes | Whoever can see the photo | Self (stamped) | Self (unlike) | One per person per photo. |
| Photo flags | Flagger; moderators | `api.flag_photo` | `api.moderate_photo` | One flag hides the photo until reviewed. |
| **Image embeddings** | **Nobody at runtime** | `api.store_embedding` (owner of the photo) | Deleted when a photo stops being shared | Matching happens inside `api.match_refs`, scoped to the caller's neighbourhood; vectors never leave the database. |
| **Reports** | **Reporter; moderators of that neighbourhood** | Reporter (stamped; status forced to `new`) | Status only via `api.report_transition` | Same rule for every report type. Not counted in metrics, not part of summaries, does not bump the live-refresh revision. |
| **Precise incident location** (`report_locations`) | **Report access AND verified** | Reporter, with the report | — | An unverified moderator sees the report without it. An unverified reporter does not get it echoed back either. |
| **A guest's report** (`reports.from_guest`, set by the database) | The guest who sent it; **verified caretakers and moderators of that neighbourhood**. A possible-abuse report: the guest and moderators only | A guest, in words only: three an hour, ten in all, sixty a day from all guests; contact details, links, coordinates and addresses refused | A verified caretaker or moderator takes it, gives it back or records one outcome, only through `api.report_check`. Closing stays with moderators | No exact place and no evidence can be attached (both tables stay closed to guests). The guest reads fixed sentences and never the caretaker's name. Outlives the guest session with the sender removed. No effect on the map, the revision, metrics or the game. Guests exist only in the fictional demo neighbourhood. |
| Report evidence | Uploader while a draft; then reporter and moderators | Uploader | Attach to own report; discard own draft | Served only by `/api/evidence/[id]`. |
| Report status history | Moderators | Trigger / `api.report_transition` | — | Reason required for every change. |
| Internal notes (`report_notes`) | Moderators | `api.report_add_note` | — | Never visible to the reporter. |
| Reporter updates (`report_updates`) | Reporter; moderators | `api.report_add_update` | — | Passes the shared-text guard (no contact details, addresses, accusations). |
| Verification requests | Requester; moderators | `api.request_verification` | `api.decide_verification` — not by the requester | One pending request per membership. |
| Merge records, audit events | Moderators of that neighbourhood | Functions only | Nobody (no update/delete grant) | Audit rows for verification, photo moderation, report status, merges, role changes. |
| AI run telemetry (`ai_runs`) | Nobody at runtime | `api.log_ai_run` | — | Task, model, latency, outcome. Never prompts, notes, transcripts or images. |
| Usage counts (`metric_events`) | Aggregates via `api.metrics_summary` (moderators) | `api.track` | — | Names from a fixed list; report-related names are excluded from the summary. |
| Sessions, recovery tokens, login attempts, rate events | Nobody at runtime | `auth.*` / `api.rate_check` | — | Tokens stored as SHA-256 hashes. |

## Rules that apply to every write

- **Identity, neighbourhood and timestamps are server-derived.** `app.stamp()` overwrites author/owner/reporter and neighbourhood columns on insert and resets protected columns (status, version, removal fields). Tests forge each of these and check the stored row.
- **Shared text is guarded in the database** (`app.guard_shared_text`): names, notes, captions, bios, follow-up text and reporter updates are rejected if they contain coordinates, street-style addresses or unit numbers, phone numbers, emails, handles, links, or accusation wording. This applies to direct writes too, not only to the forms.
- **Cross-neighbourhood references are impossible** by composite foreign keys `(id, neighbourhood_id)`, independent of the policies.
- **Sensitive actions are rate-limited** per person (`api.rate_check`): joining, logging, uploads, likes, flags, reports, verification requests and every AI call.

## Storage

| Object | Where | How it is reached |
|---|---|---|
| Photos, thumbnails | `STORAGE_DIR` (default `.data/storage`, outside `public/`), keys like `p/3f/<uuid>.jpg` | `GET /api/media/[id]` looks the key up with the caller's credentials; a miss is a 404 whether the photo is absent or not theirs. |
| Report evidence | same store, `e/..` keys | `GET /api/evidence/[id]`, same pattern. |
| Temporary Identify uploads | same store, private rows that expire after 60 minutes | Purged by `sweep()` (runs every few minutes while the app is in use); files the database no longer knows about are removed once they are 15 minutes old. |

All uploads are decoded, checked (type by content, ≤ 8 MB, ≤ 40 megapixels, not animated, ≥ 64 px), rotated to their EXIF orientation, re-encoded to JPEG and stored **without** EXIF, GPS, XMP or IPTC (`tests/unit/images.test.ts`, GPS-tagged fixture).
