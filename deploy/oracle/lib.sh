#!/usr/bin/env bash
# Shared settings and helpers for the Ranew host scripts. Sourced by the other scripts, never run directly.
# NOT EXECUTED BY ITS AUTHOR: written on a Windows machine with no Ubuntu/ARM64 host available. Syntax was
# checked with `bash -n`; behaviour is unverified until it runs on a real host.

RANEW_USER="${RANEW_USER:-ranew}"
RANEW_HOME="${RANEW_HOME:-/var/lib/ranew}"        # state: storage, models, data, caches
RANEW_ROOT="${RANEW_ROOT:-/opt/ranew}"            # code: releases/<id>, current -> releases/<id>, ops/
RANEW_ETC="${RANEW_ETC:-/etc/ranew}"              # configuration and secrets
RANEW_BACKUPS="${RANEW_BACKUPS:-/var/backups/ranew}"
RANEW_DB="${RANEW_DB:-ranew}"
RANEW_WEB_PORT="${RANEW_WEB_PORT:-3000}"
RANEW_PG_PORT="${RANEW_PG_PORT:-5432}"
NODE_BIN="${NODE_BIN:-/usr/local/bin/node}"
export PATH="/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

log()  { printf '[ranew] %s\n' "$*"; }
warn() { printf '[ranew] WARNING: %s\n' "$*" >&2; }
die()  { printf '[ranew] ERROR: %s\n' "$*" >&2; exit 1; }

need_root() { [ "$(id -u)" -eq 0 ] || die "run this as root (sudo)"; }

need_env_files() {
  [ -r "$RANEW_ETC/ranew.env" ] || die "$RANEW_ETC/ranew.env is missing; run setup.sh first"
  [ -r "$RANEW_ETC/admin.env" ] || die "$RANEW_ETC/admin.env is missing; run setup.sh first"
}

# Read one KEY from an env file without executing the file.
env_value() {  # env_value <file> <KEY>
  sed -n "s/^$2=//p" "$1" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"
}

pg_ready() { pg_isready -q -h 127.0.0.1 -p "$RANEW_PG_PORT"; }

# psql as the database superuser over the local socket (peer authentication; no password involved).
psql_super() { runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 "$@"; }

# Run one of the app's own TypeScript scripts from a release folder as the unprivileged user, with both
# env files loaded. This is the only place the admin database credential is put into a process environment.
run_app_script() {  # run_app_script <release dir> <script.ts> [args…]
  local dir="$1"; shift
  [ -f "$dir/node_modules/tsx/dist/cli.mjs" ] || die "$dir has no node_modules/tsx (was npm ci run?)"
  (
    set -a
    # shellcheck disable=SC1091
    . "$RANEW_ETC/ranew.env"
    # shellcheck disable=SC1091
    . "$RANEW_ETC/admin.env"
    set +a
    cd "$dir" || exit 1
    exec runuser -u "$RANEW_USER" -- env HOME="$RANEW_HOME" NEXT_TELEMETRY_DISABLED=1 "$NODE_BIN" node_modules/tsx/dist/cli.mjs "$@"
  )
}

# Succeeds once GET /api/health answers {"status":"ok",…} on the loopback port.
health_ok() {
  curl -fsS --max-time 5 "http://127.0.0.1:${RANEW_WEB_PORT}/api/health" 2>/dev/null | grep -q '"status":"ok"'
}

wait_healthy() {  # wait_healthy <seconds>
  local deadline=$(( $(date +%s) + ${1:-90} ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    health_ok && return 0
    sleep 2
  done
  return 1
}

current_release() { readlink -f "$RANEW_ROOT/current" 2>/dev/null || true; }

# Point `current` at a release folder in one atomic rename.
switch_release() {  # switch_release <release dir>
  ln -sfn "$1" "$RANEW_ROOT/current.new"
  mv -T "$RANEW_ROOT/current.new" "$RANEW_ROOT/current"
}

record() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$RANEW_HOME/deploy.log"; }
