#!/usr/bin/env bash
# Build a new release of Ranew on this host, switch to it, check it, and switch back by itself if the check fails.
#
#   sudo /opt/ranew/ops/deploy.sh <ranew-source.tar.gz> [--id <name>] [--seed-demo] [--keep <n>]
#
# The archive is the repository at one commit, made on your own machine with
#   git archive --format=tar.gz -o ranew-source.tar.gz HEAD
# (tracked files only: no node_modules, no .env files, no model weights, no local data).
#
# What happens, in order:
#   1. checks: root, configuration present, PostgreSQL answering, free disk, free memory
#   2. unpack into /opt/ranew/releases/<id>, `npm ci`, `next build` as the unprivileged user
#   3. make sure the model weights listed in RANEW_MODELS are on disk (downloaded once, then reused);
#      each listed model is run once, which is also the first proof that inference works on this CPU
#   4. if this release brings database migrations: stop the app, take a backup, apply them
#   5. point /opt/ranew/current at the new release and restart the web app and the worker
#   6. poll http://127.0.0.1:3000/api/health for up to 90 s
#   7. on failure: point `current` back at the previous release, restore the pre-migration backup if
#      migrations were applied, restart, check again, and exit non-zero
#   8. on success: remove releases beyond the newest <n> (default 3; the previous one is always kept)
#
# The site is unavailable for a few seconds during step 5, and for the length of the backup and
# migrations when step 4 applies. The previous release folder is never modified.
#
# NOT EXECUTED BY ITS AUTHOR (no Linux host was available). `bash -n` passes; behaviour is unverified.
set -euo pipefail
umask 022
# shellcheck source=deploy/oracle/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
need_root
need_env_files

ARCHIVE=""
RELEASE_ID=""
SEED_DEMO=0
KEEP=3
while [ $# -gt 0 ]; do
  case "$1" in
    --id) RELEASE_ID="${2:?--id needs a value}"; shift 2 ;;
    --seed-demo) SEED_DEMO=1; shift ;;
    --keep) KEEP="${2:?--keep needs a value}"; shift 2 ;;
    -*) die "unknown option $1" ;;
    *) [ -z "$ARCHIVE" ] || die "only one archive can be given"; ARCHIVE="$1"; shift ;;
  esac
done
[ -n "$ARCHIVE" ] || die "usage: deploy.sh <ranew-source.tar.gz> [--id <name>] [--seed-demo] [--keep <n>]"
[ -r "$ARCHIVE" ] || die "cannot read $ARCHIVE"
case "$KEEP" in *[!0-9]*|"") die "--keep must be a whole number" ;; esac
[ "$KEEP" -ge 2 ] || die "--keep must be at least 2 (the running release and the one before it)"
[ -n "$RELEASE_ID" ] || RELEASE_ID="$(date -u +%Y%m%dT%H%M%SZ)"
case "$RELEASE_ID" in *[!A-Za-z0-9._-]*|.*) die "--id may contain only letters, digits, dot, dash and underscore" ;; esac

NEW="$RANEW_ROOT/releases/$RELEASE_ID"
PREVIOUS="$(current_release)"
[ ! -e "$NEW" ] || die "$NEW already exists; choose another --id"

# One deploy, restore or rollback at a time.
exec 9> /run/ranew-deploy.lock
flock -n 9 || die "another deploy, rollback or restore is running"

# ───────────────────────── 1. checks ─────────────────────────
[ -x "$NODE_BIN" ] || die "$NODE_BIN is missing; run setup.sh"
pg_ready || die "PostgreSQL is not accepting connections on 127.0.0.1:${RANEW_PG_PORT}"
FREE_MB="$(df -Pm "$RANEW_ROOT" | awk 'NR == 2 {print $4}')"
[ "$FREE_MB" -ge 4096 ] || die "only ${FREE_MB} MiB free under $RANEW_ROOT; a build needs about 4 GiB. Remove old releases or backups first."
AVAIL_MB="$(awk '/MemAvailable/ {print int($2 / 1024)}' /proc/meminfo)"
[ "$AVAIL_MB" -ge 1536 ] || warn "only ${AVAIL_MB} MiB of memory is available; the build may be slow or be killed. Consider stopping ranew-worker for the build."
DEMO_MODE_VALUE="$(env_value "$RANEW_ETC/ranew.env" DEMO_MODE)"
MODELS_WANTED="$(env_value "$RANEW_ETC/ranew.env" RANEW_MODELS)"
MODEL_DIR="$(env_value "$RANEW_ETC/ranew.env" RANEW_MODEL_DIR)"
[ "$SEED_DEMO" -eq 0 ] || [ "$DEMO_MODE_VALUE" = "1" ] || die "--seed-demo needs DEMO_MODE=1 in $RANEW_ETC/ranew.env"
for m in $MODELS_WANTED; do
  case "$m" in embed|detect|asr|llm) ;; *) die "RANEW_MODELS contains '$m'; allowed: embed detect asr llm" ;; esac
done

as_ranew() {  # as_ranew <dir> <command…>: no secrets in the environment
  local dir="$1"; shift
  ( cd "$dir" && runuser -u "$RANEW_USER" -- env HOME="$RANEW_HOME" npm_config_cache="$RANEW_HOME/npm-cache" \
      npm_config_update_notifier=false NEXT_TELEMETRY_DISABLED=1 CI=1 "$@" )
}

cleanup_failed_build() {
  warn "the build did not finish; removing $NEW. The running release was not touched."
  rm -rf -- "$NEW"
}

# ───────────────────────── 2. unpack and build ─────────────────────────
log "release $RELEASE_ID: unpacking"
install -d -m 0755 -o "$RANEW_USER" -g "$RANEW_USER" "$NEW"
trap cleanup_failed_build EXIT
# Accept an archive with the files at the top level or inside one folder.
# (The listing is captured first: with pipefail, `tar | grep -q` fails when grep stops reading early.)
LISTING="$(tar -tzf "$ARCHIVE")"
if grep -qx -e 'package.json' -e './package.json' <<< "$LISTING"; then STRIP=0; else STRIP=1; fi
unset LISTING
tar -xzf "$ARCHIVE" -C "$NEW" --strip-components="$STRIP" --no-same-owner --no-same-permissions
chown -R "$RANEW_USER:$RANEW_USER" "$NEW"
for f in package.json package-lock.json next.config.ts scripts/db.ts worker/server.ts db/migrations; do
  [ -e "$NEW/$f" ] || die "$f is not in the archive; is this the Ranew repository?"
done

# The app's scripts create .env.local/.env.admin.local with development secrets (and demo mode on) when
# either is missing. Empty placeholders stop that; the real settings arrive through the environment.
for f in .env.local .env.admin.local; do
  printf '# Placeholder. Production settings live in %s and are passed in the environment.\n' "$RANEW_ETC" > "$NEW/$f"
done
# Writable state stays outside the release: .data (seed cache, the password-reset outbox) and Next's cache.
rm -rf "$NEW/.data"
ln -s "$RANEW_HOME/data" "$NEW/.data"
chown -h "$RANEW_USER:$RANEW_USER" "$NEW/.env.local" "$NEW/.env.admin.local" "$NEW/.data"

log "installing dependencies (npm ci)"
as_ranew "$NEW" npm ci --no-audit --no-fund
log "building (next build); this takes several minutes on two cores"
install -d -m 0700 -o "$RANEW_USER" -g "$RANEW_USER" "$RANEW_HOME/next-cache"
as_ranew "$NEW" env NODE_ENV=production NODE_OPTIONS=--max-old-space-size=2048 "$NODE_BIN" node_modules/next/dist/bin/next build
[ -f "$NEW/.next/BUILD_ID" ] || die "the build finished without .next/BUILD_ID"
rm -rf "$NEW/.next/cache"
ln -s "$RANEW_HOME/next-cache" "$NEW/.next/cache"
printf '%s\n' "$RELEASE_ID" > "$NEW/RELEASE"

# ───────────────────────── 3. model weights ─────────────────────────
if [ -n "$MODELS_WANTED" ]; then
  log "checking model weights: $MODELS_WANTED (first time: a download from huggingface.co)"
  # shellcheck disable=SC2086
  as_ranew "$NEW" env RANEW_MODEL_DIR="$MODEL_DIR" "$NODE_BIN" node_modules/tsx/dist/cli.mjs worker/pull.ts $MODELS_WANTED \
    || die "a listed model could not be downloaded or run; see the lines above"
else
  warn "RANEW_MODELS is empty: no AI feature will work (every one has a manual path)"
fi
case " $MODELS_WANTED " in
  *" llm "*) ;;
  *) if [ -n "$(find "$MODEL_DIR" -maxdepth 2 -type d \( -iname '*instruct*' -o -iname '*qwen*' \) 2>/dev/null)" ]; then
       warn "language model weights are on disk although 'llm' is not in RANEW_MODELS; the worker can still load them. Delete that folder under $MODEL_DIR to switch the language model off."
     fi ;;
esac

# From here on the release is read-only to the service user.
chown -RhP root:root "$NEW"   # -h/-P: change the links themselves, never what .data and .next/cache point to
chmod -R u=rwX,go=rX "$NEW"

# ───────────────────────── 4. database migrations ─────────────────────────
PENDING=""
if [ -n "$(psql_super -At -c "select to_regclass('public.schema_migrations')" "$RANEW_DB")" ]; then
  APPLIED="$(psql_super -At -c "select name from public.schema_migrations order by name" "$RANEW_DB")"
else
  APPLIED=""
fi
for f in "$NEW"/db/migrations/*.sql; do
  name="$(basename "$f")"
  grep -qxF -- "$name" <<< "$APPLIED" || PENDING="$PENDING $name"
done
# A release must never be older than the database it runs against.
if [ -n "$APPLIED" ]; then
  while IFS= read -r name; do
    [ -f "$NEW/db/migrations/$name" ] || die "the database has migration $name which this release does not contain; deploying it would run old code on a newer schema"
  done <<< "$APPLIED"
fi

trap - EXIT   # the build is complete; from here failures are handled explicitly
PRE_BACKUP=""
MIGRATED=0
WAS_DOWN=0

restart_services() { systemctl restart ranew-worker.service ranew-web.service; }

roll_back() {  # roll_back <reason>
  warn "ROLLING BACK: $1"
  record "deploy $RELEASE_ID FAILED: $1"
  systemctl stop ranew-web.service ranew-worker.service 2>/dev/null || true
  if [ "$MIGRATED" -eq 1 ] && [ -n "$PRE_BACKUP" ] && [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
    warn "restoring the database and photos from $PRE_BACKUP (taken just before the migrations)"
    "$RANEW_ROOT/ops/restore.sh" --live "$PRE_BACKUP" --yes --no-lock --no-start --release "$PREVIOUS" \
      || warn "THE RESTORE FAILED. The database may hold the new schema. Backup to restore by hand: $PRE_BACKUP"
  elif [ "$MIGRATED" -eq 1 ]; then
    warn "this was the first release, so there is no earlier schema to return to; the database was left as the failed migration run left it (backup of the state before: ${PRE_BACKUP:-none})"
  fi
  if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
    switch_release "$PREVIOUS"
    restart_services || true
    if wait_healthy 90; then
      warn "the previous release $(basename "$PREVIOUS") is serving again"
    else
      warn "the previous release did not pass its health check either; see: journalctl -u ranew-web -n 100"
    fi
  else
    warn "there is no previous release to return to; the services are stopped"
  fi
  mv "$NEW" "$NEW.failed" 2>/dev/null || true
  warn "the failed release was kept for inspection at $NEW.failed"
  exit 1
}

if [ -n "$PENDING" ]; then
  log "pending migrations:$PENDING"
  log "stopping the app, taking a backup, then migrating"
  systemctl stop ranew-web.service ranew-worker.service 2>/dev/null || true
  WAS_DOWN=1
  PRE_BACKUP="$("$RANEW_ROOT/ops/backup.sh" --label "pre-$RELEASE_ID" | tail -n 1)" || roll_back "the pre-migration backup failed; nothing was changed"
  [ -d "$PRE_BACKUP" ] || roll_back "the pre-migration backup did not report a folder; nothing was changed"
  MIGRATED=1
  run_app_script "$NEW" scripts/db.ts migrate || roll_back "a migration failed"
else
  # No schema change, but still run the app's bootstrap: it is idempotent and keeps role passwords and grants in step with the env files.
  run_app_script "$NEW" scripts/db.ts migrate || roll_back "database bootstrap failed"
fi

if [ "$SEED_DEMO" -eq 1 ]; then
  log "loading the fictional demo data (replaces earlier demo data only)"
  run_app_script "$NEW" scripts/seed.ts || roll_back "the demo seed failed"
fi

# ───────────────────────── 5–7. switch, restart, check ─────────────────────────
log "switching to $RELEASE_ID"
switch_release "$NEW"
restart_services || roll_back "systemd could not start the services"
if ! wait_healthy 90; then
  journalctl -u ranew-web.service -n 30 --no-pager >&2 || true
  roll_back "the new release did not answer /api/health within 90 s"
fi
systemctl is-active --quiet ranew-worker.service || warn "the web app is healthy but ranew-worker is not running; AI features will show their manual path (journalctl -u ranew-worker -n 50)"
record "deploy $RELEASE_ID ok (previous: $(basename "${PREVIOUS:-none}"); migrations:${PENDING:- none})"
log "release $RELEASE_ID is live and healthy"
[ "$WAS_DOWN" -eq 0 ] || log "the app was stopped for the backup and migrations"

# ───────────────────────── 8. keep the newest releases ─────────────────────────
mapfile -t OLD < <(find "$RANEW_ROOT/releases" -mindepth 1 -maxdepth 1 -type d ! -name '*.failed' -printf '%T@ %p\n' | sort -rn | cut -d' ' -f2- | tail -n +"$(( KEEP + 1 ))")
for d in "${OLD[@]}"; do
  [ "$d" != "$NEW" ] && [ "$d" != "$PREVIOUS" ] || continue
  rm -rf -- "$d"
  log "removed old release $(basename "$d")"
done
# Failed builds are kept for a week for inspection.
find "$RANEW_ROOT/releases" -mindepth 1 -maxdepth 1 -type d -name '*.failed' -mtime +7 -exec rm -rf -- {} +

log "next: sudo $RANEW_ROOT/ops/verify.sh   (docs/deploy-oracle.md, 'Verification')"
