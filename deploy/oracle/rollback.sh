#!/usr/bin/env bash
# Switch Ranew back to an earlier release that is still on disk.
#
#   sudo /opt/ranew/ops/rollback.sh                 # the release before the current one
#   sudo /opt/ranew/ops/rollback.sh <release id>    # a named release (ls /opt/ranew/releases)
#   sudo /opt/ranew/ops/rollback.sh --list
#
# It changes code only. It refuses when the database holds a migration the target release does not
# contain, because old code on a newer schema is not something the app was tested for. In that case
# restore the backup that deploy.sh took before migrating (named "…-pre-<release id>"):
#   sudo /opt/ranew/ops/restore.sh --live /var/backups/ranew/<that folder>
# and then run this script again.
#
# After switching it restarts the services and checks /api/health; if the target does not come up it
# switches back to the release it started from.
#
# NOT EXECUTED BY ITS AUTHOR (no Linux host was available). `bash -n` passes; behaviour is unverified.
set -euo pipefail
# shellcheck source=deploy/oracle/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
need_root

CURRENT="$(current_release)"
list_releases() { find "$RANEW_ROOT/releases" -mindepth 1 -maxdepth 1 -type d ! -name '*.failed' -printf '%T@ %p\n' | sort -rn | cut -d' ' -f2-; }

if [ "${1:-}" = "--list" ]; then
  while IFS= read -r d; do
    [ -n "$d" ] || continue
    if [ "$d" = "$CURRENT" ]; then printf '  %s  (current)\n' "$(basename "$d")"; else printf '  %s\n' "$(basename "$d")"; fi
  done <<< "$(list_releases)"
  exit 0
fi

if [ -n "${1:-}" ]; then
  case "$1" in *[!A-Za-z0-9._-]*|.*) die "that is not a release id; see --list" ;; esac
  TARGET="$RANEW_ROOT/releases/$1"
else
  TARGET=""
  while IFS= read -r d; do
    if [ -n "$d" ] && [ "$d" != "$CURRENT" ]; then TARGET="$d"; break; fi
  done <<< "$(list_releases)"
  [ -n "$TARGET" ] || die "there is no earlier release on disk"
fi
[ -d "$TARGET" ] || die "$TARGET does not exist; see --list"
[ "$TARGET" != "$CURRENT" ] || die "$(basename "$TARGET") is already the current release"
[ -f "$TARGET/.next/BUILD_ID" ] || die "$(basename "$TARGET") has no finished build"

exec 9> /run/ranew-deploy.lock
flock -n 9 || die "a deploy, rollback or restore is running"

pg_ready || die "PostgreSQL is not accepting connections"
if [ -n "$(psql_super -At -c "select to_regclass('public.schema_migrations')" "$RANEW_DB")" ]; then
  while IFS= read -r name; do
    [ -z "$name" ] || [ -f "$TARGET/db/migrations/$name" ] \
      || die "the database has migration $name, which release $(basename "$TARGET") does not contain. Restore the pre-migration backup first (see the top of this file)."
  done <<< "$(psql_super -At -c "select name from public.schema_migrations order by name" "$RANEW_DB")"
fi

log "switching from $(basename "${CURRENT:-none}") to $(basename "$TARGET")"
switch_release "$TARGET"
systemctl restart ranew-worker.service ranew-web.service || true
if wait_healthy 90; then
  record "rollback to $(basename "$TARGET") ok (from $(basename "${CURRENT:-none}"))"
  log "release $(basename "$TARGET") is live and healthy"
  exit 0
fi

warn "release $(basename "$TARGET") did not answer /api/health within 90 s"
journalctl -u ranew-web.service -n 30 --no-pager >&2 || true
if [ -n "$CURRENT" ] && [ -d "$CURRENT" ]; then
  warn "switching back to $(basename "$CURRENT")"
  switch_release "$CURRENT"
  systemctl restart ranew-worker.service ranew-web.service || true
  if wait_healthy 90; then warn "$(basename "$CURRENT") is serving again"; else warn "$(basename "$CURRENT") is not healthy either"; fi
fi
record "rollback to $(basename "$TARGET") FAILED"
exit 1
