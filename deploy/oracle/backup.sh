#!/usr/bin/env bash
# Back up the Ranew database and photo storage to a dated folder on this host, then apply retention.
#
#   sudo /opt/ranew/ops/backup.sh [--label daily] [--keep-days 7]
#
# Each run writes /var/backups/ranew/<UTC time>-<label>/ containing:
#   database.dump        pg_dump custom format (restore with pg_restore)
#   storage.tar.gz       the private photo folder
#   counts-before.tsv, counts-after.tsv   row counts per table taken just before and just after the dump
#   migrations.txt       the applied migration names
#   MANIFEST, SHA256SUMS
# Retention: folders older than --keep-days are deleted, but the newest three are always kept.
# The backups live on the instance's own boot volume: they protect against a bad release or a bad
# migration, NOT against losing the instance. Copy them off the host as well (docs/deploy-oracle.md, "Backups").
#
# NOT EXECUTED BY ITS AUTHOR (no Linux host was available). `bash -n` passes.
set -euo pipefail
umask 077
# shellcheck source=deploy/oracle/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
need_root

LABEL="daily"
KEEP_DAYS="${RANEW_BACKUP_KEEP_DAYS:-7}"
ALWAYS_KEEP=3
while [ $# -gt 0 ]; do
  case "$1" in
    --label) LABEL="${2:?--label needs a value}"; shift 2 ;;
    --keep-days) KEEP_DAYS="${2:?--keep-days needs a value}"; shift 2 ;;
    *) die "unknown option $1" ;;
  esac
done
case "$LABEL" in *[!A-Za-z0-9._-]*|"") die "--label may contain only letters, digits, dot, dash and underscore" ;; esac
case "$KEEP_DAYS" in *[!0-9]*|"") die "--keep-days must be a whole number" ;; esac

pg_ready || die "PostgreSQL is not accepting connections; no backup was taken"
[ -d "$RANEW_HOME/storage" ] || die "$RANEW_HOME/storage does not exist"
install -d -m 0700 "$RANEW_BACKUPS"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$RANEW_BACKUPS/${STAMP}-${LABEL}"
TMP="${DEST}.partial"
[ ! -e "$DEST" ] && [ ! -e "$TMP" ] || die "$DEST already exists"

# Room for it? Uncompressed sizes are used as the estimate, plus 1 GB to spare.
STORAGE_KB="$(du -sk "$RANEW_HOME/storage" | cut -f1)"
DB_BYTES="$(psql_super -At -c "select pg_database_size('${RANEW_DB}')" postgres)"
NEED_KB=$(( STORAGE_KB + DB_BYTES / 1024 + 1048576 ))
FREE_KB="$(df -Pk "$RANEW_BACKUPS" | awk 'NR == 2 {print $4}')"
[ "$FREE_KB" -gt "$NEED_KB" ] || die "not enough free space for a backup: need about $(( NEED_KB / 1024 )) MiB, have $(( FREE_KB / 1024 )) MiB. Delete old backups or copy them off the host first."

mkdir "$TMP"
trap 'rm -rf "$TMP"' EXIT

# Row counts for every application table, as "schema.table<TAB>count", sorted.
counts() {
  psql_super -At -F "$(printf '\t')" "$1" <<'SQL'
select table_schema || '.' || table_name,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
  from information_schema.tables
 where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
 order by 1;
SQL
}

counts "$RANEW_DB" > "$TMP/counts-before.tsv"
# The dump is read by root from pg_dump's standard output, so the postgres user needs no access to the backup folder.
runuser -u postgres -- pg_dump --format=custom --compress=6 --no-password "$RANEW_DB" > "$TMP/database.dump"
counts "$RANEW_DB" > "$TMP/counts-after.tsv"
pg_restore --list "$TMP/database.dump" > /dev/null || die "the dump just written cannot be read back"
psql_super -At -c "select name from public.schema_migrations order by name" "$RANEW_DB" > "$TMP/migrations.txt" 2>/dev/null || : > "$TMP/migrations.txt"

tar -C "$RANEW_HOME" -czf "$TMP/storage.tar.gz" storage
STORAGE_FILES="$(tar -tzf "$TMP/storage.tar.gz" | grep -vc '/$' || true)"

( cd "$TMP" && sha256sum database.dump storage.tar.gz counts-before.tsv counts-after.tsv migrations.txt > SHA256SUMS )
{
  echo "created_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "label=$LABEL"
  echo "database=$RANEW_DB"
  echo "postgres_version=$(psql_super -At -c 'show server_version' postgres)"
  echo "release=$(basename "$(current_release)")"
  echo "database_dump_bytes=$(stat -c %s "$TMP/database.dump")"
  echo "storage_archive_bytes=$(stat -c %s "$TMP/storage.tar.gz")"
  echo "storage_files=$STORAGE_FILES"
  echo "migrations=$(wc -l < "$TMP/migrations.txt")"
} > "$TMP/MANIFEST"

mv "$TMP" "$DEST"
trap - EXIT
log "backup written: $DEST ($(du -sh "$DEST" | cut -f1); $STORAGE_FILES stored files)"

# Retention: the newest $ALWAYS_KEEP are never deleted; beyond those, anything older than $KEEP_DAYS days goes.
mapfile -t ALL < <(find "$RANEW_BACKUPS" -mindepth 1 -maxdepth 1 -type d -name '20*' ! -name '*.partial' | sort -r)
for i in "${!ALL[@]}"; do
  [ "$i" -ge "$ALWAYS_KEEP" ] || continue
  if [ -n "$(find "${ALL[$i]}" -maxdepth 0 -mtime +"$KEEP_DAYS")" ]; then
    rm -rf -- "${ALL[$i]}"
    log "removed old backup $(basename "${ALL[$i]}")"
  fi
done
# Leftovers of runs that were interrupted more than a day ago.
find "$RANEW_BACKUPS" -mindepth 1 -maxdepth 1 -type d -name '*.partial' -mtime +0 -exec rm -rf -- {} +

echo "$DEST"
