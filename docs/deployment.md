# Deployment, health check and rollback

**Status: a demo is deployed** at https://ranew-cats.eastasia.cloudapp.azure.com since 26 December 2026, on one Azure for Students server (see `docs/deploy-azure.md`). Nothing has run on Oracle. The rest of this page was written before that deployment: The app was run and tested on one development laptop, in development mode and as a production build (`npm run build` + `npm run start`). The `Dockerfile` in the repository root has **not** been built or run (Docker was not available) and should be treated as a draft.

## What a hosted deployment needs

| Piece | Local build uses | Hosted equivalent | Change required |
|---|---|---|---|
| Database | PostgreSQL 18 started by `embedded-postgres` | Any managed PostgreSQL 15+ (Supabase, Neon, RDS…) | Set the three `DATABASE_URL_*` variables. Create the `ranew_app` / `ranew_auth` login roles with the passwords you choose (`scripts/lib/dbadmin.ts` `bootstrap` does this). Run `npm run db:migrate`. |
| Auth | Own tables and functions in the `auth` schema (scrypt hashes, hashed session tokens) | Same, or Supabase Auth | To switch to Supabase Auth, replace `app.uid()` with a lookup of `auth.uid()`; policies do not change because they only call `app.uid()`. Not done. |
| Object storage | Private folder on disk behind authenticated routes | S3 / Supabase Storage private bucket | Re-implement the four functions in `src/server/storage.ts`. Keep the bucket private; keep serving through the routes. Not done. |
| Vector search | `real[]` column, exact scan inside `api.match_refs` | `pgvector` | Change the column type and the `app.dot` call; fine as-is for hundreds of photos per neighbourhood. Not done. |
| Inference worker | Second Node process on `127.0.0.1:8791` with a shared secret | Same container, or a separate private service | Never expose it publicly. Needs about 2 GB RAM with all four models loaded; they unload when idle. |
| Email | Recovery links are written to `.data/outbox.log` | Any transactional mail provider | Replace the outbox write in `src/server/auth.ts` (marked "A real deployment must plug a mailer in here"). Not done — **account recovery does not work for real users until this exists.** |
| TLS | none (localhost) | Terminate HTTPS at a proxy | Set `COOKIE_SECURE=1` and `APP_URL` to the public origin (used for the same-origin check). |

## Configuration

`.env.example` lists every variable with placeholders. `npm run setup` generates local secrets into `.env.local` (read by the app) and `.env.admin.local` (read by scripts only). Both are git-ignored. For a real neighbourhood set `DEMO_MODE=0`: this removes the demo sign-in buttons, and `npm run db:seed` / `npm run demo:reset` refuse to run.

Demo reset only touches rows belonging to neighbourhoods flagged `is_demo`, and only when `DEMO_MODE=1`.

## Health check

`GET /api/health` → `200 {"status":"ok","database":"ok"}` when the app can reach the database with the sign-in role; `503` otherwise. It reveals nothing about data. The inference worker has its own `GET /health` on its private port, listing which models are present. A worker outage does not fail the app's health check on purpose: every AI feature has a manual path.

## Release steps

1. `npm ci && npm run lint && npm run typecheck && npm test` on the commit to release.
2. Back up the database (`pg_dump --format=custom`).
3. `npm run db:migrate` with admin credentials. Migrations are plain SQL files applied in order and recorded in `schema_migrations`; each runs in a transaction.
4. `npm run build`, start the new version, check `/api/health`, sign in, load Today.

## Rollback

- **Application only** (no migration in the release): start the previous build. Sessions live in the database, so people stay signed in.
- **Release included a migration:** migrations here are forward-only; there are no down scripts. Stop the app, restore the `pg_dump` from step 2 (`pg_restore --clean --if-exists`), start the previous build. Care logs written between the backup and the rollback are lost — take the backup immediately before migrating and keep the window short.
- **Storage:** photos are immutable files under random keys; a rollback never needs to touch them. Files without a database row are removed by the sweep after 15 minutes, so restore the database *before* starting the app, or set aside a copy of the storage folder first.
- **Models:** pinned by name in `worker/models.ts` and cached in `.models/`. Changing the image encoder changes the embedding version; old embeddings are ignored (matching filters on version) until photos are re-embedded.

## Operator tasks

`npm run admin -- neighbourhood "<name>" <time zone>`, `invite "<name>"`, `moderator <email>`, `sweep`. These use the admin connection and are not reachable from the web app.
