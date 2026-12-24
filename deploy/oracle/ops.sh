#!/usr/bin/env bash
# Operator tasks on the host, run with the production settings and the admin database credential.
#
#   sudo /opt/ranew/ops/ops.sh admin neighbourhood "Maple Walk" Asia/Singapore
#   sudo /opt/ranew/ops/ops.sh admin invite "Maple Walk" 25 30        # prints an invite code once
#   sudo /opt/ranew/ops/ops.sh admin moderator someone@example.org
#   sudo /opt/ranew/ops/ops.sh admin sweep                            # purge expired private uploads
#   sudo /opt/ranew/ops/ops.sh seed-demo                              # (re)load the fictional demo; needs DEMO_MODE=1
#   sudo /opt/ranew/ops/ops.sh migrate                                # bootstrap roles and apply pending migrations
#   sudo /opt/ranew/ops/ops.sh models                                 # after editing RANEW_MODELS: fetch and test the listed weights, restart the worker
#   sudo /opt/ranew/ops/ops.sh outbox                                 # show password-reset links waiting to be passed on
#   sudo /opt/ranew/ops/ops.sh status
#
# These call the app's own scripts (scripts/admin.ts, scripts/seed.ts, scripts/db.ts) in the current release.
# `db:reset` is deliberately not offered: it drops the database.
#
# NOT EXECUTED BY ITS AUTHOR (no Linux host was available). `bash -n` passes; behaviour is unverified.
set -euo pipefail
# shellcheck source=deploy/oracle/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
need_root

CMD="${1:-}"
[ -n "$CMD" ] || die "usage: ops.sh admin <…> | seed-demo | migrate | models | outbox | status"
shift
REL="$(current_release)"

case "$CMD" in
  admin|seed-demo|migrate|models)
    need_env_files
    [ -n "$REL" ] && [ -d "$REL" ] || die "no release is deployed yet"
    pg_ready || die "PostgreSQL is not accepting connections"
    ;;
esac

case "$CMD" in
  admin)
    run_app_script "$REL" scripts/admin.ts "$@"
    ;;
  seed-demo)
    [ "$(env_value "$RANEW_ETC/ranew.env" DEMO_MODE)" = "1" ] || die "DEMO_MODE is not 1 in $RANEW_ETC/ranew.env"
    run_app_script "$REL" scripts/seed.ts
    ;;
  migrate)
    run_app_script "$REL" scripts/db.ts migrate
    ;;
  models)
    # Downloads go to huggingface.co, once per model; each listed model is then run once as a test.
    # No secret is passed to this step: only the model folder.
    WANTED="$(env_value "$RANEW_ETC/ranew.env" RANEW_MODELS)"
    MODEL_DIR="$(env_value "$RANEW_ETC/ranew.env" RANEW_MODEL_DIR)"
    [ -n "$WANTED" ] || die "RANEW_MODELS is empty in $RANEW_ETC/ranew.env"
    for m in $WANTED; do
      case "$m" in embed|detect|asr|llm) ;; *) die "RANEW_MODELS contains '$m'; allowed: embed detect asr llm" ;; esac
    done
    log "fetching and testing: $WANTED"
    # shellcheck disable=SC2086
    ( cd "$REL" && runuser -u "$RANEW_USER" -- env HOME="$RANEW_HOME" RANEW_MODEL_DIR="$MODEL_DIR" "$NODE_BIN" node_modules/tsx/dist/cli.mjs worker/pull.ts $WANTED ) \
      || die "a listed model could not be downloaded or run; the worker was not restarted"
    case " $WANTED " in
      *" llm "*) ;;
      *) if [ -n "$(find "$MODEL_DIR" -maxdepth 2 -type d \( -iname '*instruct*' -o -iname '*qwen*' \) 2>/dev/null)" ]; then
           warn "language model weights are still on disk; the worker can load them. To switch the language model off, delete that folder under $MODEL_DIR and run this command again."
         fi ;;
    esac
    systemctl restart ranew-worker.service
    log "worker restarted"
    ;;
  outbox)
    # The app has no mailer: reset links are appended to this file for an operator to pass on in person.
    # The links are credentials. Show them only on a private screen and never paste them into a ticket.
    if [ -s "$RANEW_HOME/data/outbox.log" ]; then tail -n 20 "$RANEW_HOME/data/outbox.log"; else log "the outbox is empty"; fi
    ;;
  status)
    printf 'release:  %s\n' "$(basename "${REL:-none}")"
    for u in ranew-web ranew-worker caddy "postgresql@*" ranew-backup.timer; do
      printf '%-22s %s\n' "$u" "$(systemctl is-active "$u" 2>/dev/null | sort -u | tr '\n' ' ')"
    done
    printf 'health:   %s\n' "$(curl -fsS --max-time 5 "http://127.0.0.1:${RANEW_WEB_PORT}/api/health" 2>/dev/null || echo unreachable)"
    for u in ranew-web ranew-worker caddy; do
      printf '%-22s memory now %s, peak %s (bytes)\n' "$u" "$(systemctl show -p MemoryCurrent --value "$u" 2>/dev/null)" "$(systemctl show -p MemoryPeak --value "$u" 2>/dev/null)"
    done
    free -m | sed 's/^/          /'
    df -h / | sed 's/^/          /'
    printf 'backups:  %s\n' "$(find "$RANEW_BACKUPS" -mindepth 1 -maxdepth 1 -type d -name '20*' 2>/dev/null | wc -l) on disk, newest $(find "$RANEW_BACKUPS" -mindepth 1 -maxdepth 1 -type d -name '20*' 2>/dev/null | sort | tail -n 1 | xargs -r basename)"
    ;;
  *)
    die "unknown command '$CMD'"
    ;;
esac
