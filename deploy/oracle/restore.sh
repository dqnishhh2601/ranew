#!/usr/bin/env bash
# Restore a Ranew backup, or prove that one can be restored.
#
#   sudo /opt/ranew/ops/restore.sh --test [<backup folder>]          # safe: never touches the live data
#   sudo /opt/ranew/ops/restore.sh --live <backup folder> [--yes]    # replaces the live database and photos
#
# --test (the documented restore test; run it after the first deploy and then monthly):
#   1. verifies SHA256SUMS
#   2. restores database.dump into a scratch database "ranew_restore_test"
#   3. counts the rows of every table there and compares them with the counts recorded at backup time
#   4. unpacks storage.tar.gz into a scratch folder and compares the file count with the manifest
#   5. drops the scratch database and folder; prints PASS or FAIL and exits 0 or 1
#   With no folder given it tests the newest backup.
#
# --live:
#   1. verifies SHA256SUMS, then takes a fresh "pre-restore" backup of what is there now
#   2. stops the web app and the worker
#   3. restores into a new database, and only when that succeeded swaps it in (the old one is kept as
#      "ranew_before_restore" until the next restore); same for the photo folder ("storage.before-restore")
#   4. runs the app's own bootstrap so the login roles have the passwords in /etc/ranew
#   5. starts the services and checks /api/health
#   Everything written after the backup was taken is lost. It asks you to type the backup's name first.
#   --yes skips both the question and the extra backup of step 1 (the replaced data is still kept as in step 3).
#
# Internal options used by deploy.sh: --no-lock --no-start --release <dir>
#
# NOT EXECUTED BY ITS AUTHOR (no Linux host was available). `bash -n` passes; the restore test itself has
# therefore never been performed. It must be run on the real host before the backups are relied on.
set -euo pipefail
umask 077
# shellcheck source=deploy/oracle/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
need_root

MODE=""
SRC=""
YES=0
LOCK=1
START=1
RELEASE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --test|--live) MODE="${1#--}"; shift ;;
    --yes) YES=1; shift ;;
    --no-lock) LOCK=0; shift ;;
    --no-start) START=0; shift ;;
    --release) RELEASE="${2:?--release needs a folder}"; shift 2 ;;
    -*) die "unknown option $1" ;;
    *) [ -z "$SRC" ] || die "only one backup folder can be given"; SRC="$1"; shift ;;
  esac
done
[ -n "$MODE" ] || die "say --test or --live (see the top of this file)"
if [ -z "$SRC" ]; then
  [ "$MODE" = "test" ] || die "--live needs the backup folder to restore"
  SRC="$(find "$RANEW_BACKUPS" -mindepth 1 -maxdepth 1 -type d -name '20*' ! -name '*.partial' | sort | tail -n 1)"
  [ -n "$SRC" ] || die "there are no backups in $RANEW_BACKUPS"
fi
SRC="$(readlink -f "$SRC")"
for f in database.dump storage.tar.gz SHA256SUMS MANIFEST counts-before.tsv counts-after.tsv; do
  [ -f "$SRC/$f" ] || die "$SRC is not a complete backup: $f is missing"
done
pg_ready || die "PostgreSQL is not accepting connections"

log "verifying checksums in $SRC"
( cd "$SRC" && sha256sum --quiet -c SHA256SUMS ) || die "checksum mismatch: this backup is damaged and was not restored"

# Row counts for every application table (same query as backup.sh).
counts() {
  psql_super -At -F "$(printf '\t')" "$1" <<'SQL'
select table_schema || '.' || table_name,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
  from information_schema.tables
 where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
 order by 1;
SQL
}

# The dump refers to these roles as owners and grantees; they must exist before pg_restore runs.
ensure_roles() {
  psql_super postgres <<'SQL'
select format('create role %I nologin', r) from unnest(array['ranew_owner', 'ranew_app', 'ranew_auth']) r
 where not exists (select 1 from pg_roles where rolname = r) \gexec
SQL
}

create_db() {  # create_db <name>: same encoding and collation as setup.sh
  local major
  major="$(psql_super -At -c 'show server_version_num' postgres)"
  if [ "$major" -ge 170000 ]; then
    psql_super -c "create database $1 owner ranew_owner template template0 encoding 'UTF8' locale_provider builtin builtin_locale 'C.UTF-8' lc_collate 'C' lc_ctype 'C'" postgres
  else
    psql_super -c "create database $1 owner ranew_owner template template0 encoding 'UTF8' locale 'C.UTF-8'" postgres
  fi
}

load_dump() {  # load_dump <database>: the dump is fed on standard input so the postgres user needs no access to the backup folder
  runuser -u postgres -- pg_restore --exit-on-error --no-password -d "$1" < "$SRC/database.dump"
}

# A backup is self-consistent when nothing was written while it was taken; then both count files match
# and the restored counts must equal them exactly. If they differ (a write landed during the dump), each
# restored count must lie between the two.
compare_counts() {  # compare_counts <restored.tsv>; prints differences, returns 1 when any table is out of range
  awk -F '\t' '
    FILENAME == ARGV[1] { before[$1] = $2; next }
    FILENAME == ARGV[2] { after[$1] = $2; next }
    { seen[$1] = 1
      if (!($1 in before)) { printf "    %s: not in the backup record (restored %s)\n", $1, $2; bad = 1; next }
      lo = before[$1] + 0; hi = after[$1] + 0; if (lo > hi) { t = lo; lo = hi; hi = t }
      if ($2 + 0 < lo || $2 + 0 > hi) { printf "    %s: restored %s, recorded %s..%s\n", $1, $2, lo, hi; bad = 1 } }
    END { for (t in before) if (!(t in seen)) { printf "    %s: recorded %s, missing after restore\n", t, before[t]; bad = 1 }
          exit bad }
  ' "$SRC/counts-before.tsv" "$SRC/counts-after.tsv" "$1"
}

EXPECTED_FILES="$(env_value "$SRC/MANIFEST" storage_files)"

# ───────────────────────── --test ─────────────────────────
if [ "$MODE" = "test" ]; then
  SCRATCH_DB="ranew_restore_test"
  SCRATCH_DIR="$(mktemp -d "$RANEW_BACKUPS/.restore-test.XXXXXX")"
  cleanup() {
    psql_super -c "drop database if exists ${SCRATCH_DB} with (force)" postgres >/dev/null 2>&1 || true
    rm -rf -- "$SCRATCH_DIR"
  }
  trap cleanup EXIT
  RESULT=PASS
  ensure_roles
  psql_super -c "drop database if exists ${SCRATCH_DB} with (force)" postgres
  create_db "$SCRATCH_DB"
  log "restoring the dump into the scratch database ${SCRATCH_DB}"
  if load_dump "$SCRATCH_DB"; then
    counts "$SCRATCH_DB" > "$SCRATCH_DIR/counts-restored.tsv"
    TABLES="$(wc -l < "$SCRATCH_DIR/counts-restored.tsv")"
    ROWS="$(awk -F '\t' '{n += $2} END {print n + 0}' "$SCRATCH_DIR/counts-restored.tsv")"
    if compare_counts "$SCRATCH_DIR/counts-restored.tsv"; then
      log "database: ${TABLES} tables, ${ROWS} rows, every count matches the backup record"
    else
      warn "database: row counts differ from the backup record (listed above)"; RESULT=FAIL
    fi
    MIG_RESTORED="$(psql_super -At -c "select count(*) from public.schema_migrations" "$SCRATCH_DB" 2>/dev/null || echo 0)"
    [ "$MIG_RESTORED" = "$(env_value "$SRC/MANIFEST" migrations)" ] || { warn "migrations: restored $MIG_RESTORED, manifest says $(env_value "$SRC/MANIFEST" migrations)"; RESULT=FAIL; }
  else
    warn "database: pg_restore failed"; RESULT=FAIL
  fi
  log "unpacking the photo archive into a scratch folder"
  if tar -xzf "$SRC/storage.tar.gz" -C "$SCRATCH_DIR" --no-same-owner; then
    GOT_FILES="$(find "$SCRATCH_DIR/storage" -type f 2>/dev/null | wc -l)"
    if [ "$GOT_FILES" = "$EXPECTED_FILES" ]; then log "photos: ${GOT_FILES} files, matches the manifest"; else warn "photos: unpacked ${GOT_FILES} files, manifest says ${EXPECTED_FILES}"; RESULT=FAIL; fi
  else
    warn "photos: the archive could not be unpacked"; RESULT=FAIL
  fi
  record "restore test of $(basename "$SRC"): $RESULT"
  log "RESTORE TEST $RESULT for $(basename "$SRC") (the live database and photos were not touched)"
  [ "$RESULT" = PASS ]
  exit
fi

# ───────────────────────── --live ─────────────────────────
need_env_files
[ -n "$RELEASE" ] || RELEASE="$(current_release)"
[ -n "$RELEASE" ] && [ -d "$RELEASE" ] || die "no release folder to run the database bootstrap from; deploy first or pass --release"
if [ "$LOCK" -eq 1 ]; then
  exec 9> /run/ranew-deploy.lock
  flock -n 9 || die "a deploy, rollback or restore is running"
fi
if [ "$YES" -ne 1 ]; then
  printf 'This REPLACES the live database and photos with the backup %s.\nEverything saved since then is lost. Type the backup name to continue: ' "$(basename "$SRC")"
  read -r ANSWER
  [ "$ANSWER" = "$(basename "$SRC")" ] || die "not confirmed; nothing was changed"
  # Keep what is there now. Skipped with --yes: deploy.sh calls this right after taking that very backup.
  log "backing up the current state first"
  "$RANEW_ROOT/ops/backup.sh" --label pre-restore >/dev/null || die "could not back up the current state; nothing was changed"
fi

log "stopping the app"
systemctl stop ranew-web.service ranew-worker.service 2>/dev/null || true

NEW_DB="ranew_restore_new"
OLD_DB="ranew_before_restore"
ensure_roles
psql_super -c "drop database if exists ${NEW_DB} with (force)" postgres
create_db "$NEW_DB"
log "restoring the dump"
load_dump "$NEW_DB" || { psql_super -c "drop database if exists ${NEW_DB} with (force)" postgres; die "pg_restore failed; the live database was not changed. Start the app again with: systemctl start ranew-worker ranew-web"; }
counts "$NEW_DB" > "$RANEW_BACKUPS/.counts-restored.tsv"
compare_counts "$RANEW_BACKUPS/.counts-restored.tsv" || { rm -f "$RANEW_BACKUPS/.counts-restored.tsv"; psql_super -c "drop database if exists ${NEW_DB} with (force)" postgres; die "restored row counts do not match the backup record; the live database was not changed"; }
rm -f "$RANEW_BACKUPS/.counts-restored.tsv"

log "unpacking the photos next to the live folder"
rm -rf -- "$RANEW_HOME/storage.restoring"
install -d -m 0700 -o "$RANEW_USER" -g "$RANEW_USER" "$RANEW_HOME/storage.restoring"
tar -xzf "$SRC/storage.tar.gz" -C "$RANEW_HOME/storage.restoring" --no-same-owner
[ -d "$RANEW_HOME/storage.restoring/storage" ] || die "the photo archive has no storage folder; the live data was not changed"
GOT_FILES="$(find "$RANEW_HOME/storage.restoring/storage" -type f | wc -l)"
[ "$GOT_FILES" = "$EXPECTED_FILES" ] || die "the photo archive unpacked to ${GOT_FILES} files, manifest says ${EXPECTED_FILES}; the live data was not changed"

log "swapping the restored database and photos in"
psql_super -c "drop database if exists ${OLD_DB} with (force)" postgres
psql_super postgres <<SQL
select pg_terminate_backend(pid) from pg_stat_activity where datname = '${RANEW_DB}' and pid <> pg_backend_pid();
alter database ${RANEW_DB} rename to ${OLD_DB};
alter database ${NEW_DB} rename to ${RANEW_DB};
SQL
rm -rf -- "$RANEW_HOME/storage.before-restore"
mv "$RANEW_HOME/storage" "$RANEW_HOME/storage.before-restore"
mv "$RANEW_HOME/storage.restoring/storage" "$RANEW_HOME/storage"
rmdir "$RANEW_HOME/storage.restoring"
chown -R "$RANEW_USER:$RANEW_USER" "$RANEW_HOME/storage"
chmod 0700 "$RANEW_HOME/storage"

# Role passwords are not part of a dump. The app's bootstrap sets them from /etc/ranew and repeats the grants
# on the database itself. With the release that matches the backup this applies no migration.
log "running the database bootstrap from $(basename "$RELEASE")"
run_app_script "$RELEASE" scripts/db.ts migrate || die "the bootstrap failed after the restore; the app is stopped. Previous data: database ${OLD_DB}, folder $RANEW_HOME/storage.before-restore"

record "restored $(basename "$SRC") (previous data kept as ${OLD_DB} and storage.before-restore)"
log "restored $(basename "$SRC"). The data it replaced is kept as database ${OLD_DB} and $RANEW_HOME/storage.before-restore until the next restore."
if [ "$START" -eq 1 ]; then
  systemctl start ranew-worker.service ranew-web.service
  wait_healthy 90 || die "the app did not pass its health check after the restore; see journalctl -u ranew-web -n 100"
  log "the app is running on the restored data"
fi
