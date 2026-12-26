#!/usr/bin/env bash
# Checks to run on the host after a deploy. Read-only: it changes nothing and signs in as nobody.
#
#   sudo /opt/ranew/ops/verify.sh [--local-only]
#
# It prints one line per check (PASS / FAIL / SKIP) and exits 1 when anything failed. What it cannot check
# (camera permission on a phone, signing in, uploading a photo, data surviving a reboot) is listed at the
# end; those are in docs/deploy-oracle.md, "Verification".
#
# --local-only skips the checks made under the public name (use it before the certificate exists).
#
# NOT EXECUTED BY ITS AUTHOR (no Linux host was available). `bash -n` passes; behaviour is unverified.
set -uo pipefail
# shellcheck source=deploy/oracle/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
need_root
need_env_files

LOCAL_ONLY=0
[ "${1:-}" = "--local-only" ] && LOCAL_ONLY=1
FAILS=0
pass() { printf 'PASS  %s\n' "$*"; }
fail() { printf 'FAIL  %s\n' "$*"; FAILS=$(( FAILS + 1 )); }
skip() { printf 'SKIP  %s\n' "$*"; }
check() {  # check <description> <command…>
  local what="$1"; shift
  if "$@" >/dev/null 2>&1; then pass "$what"; else fail "$what"; fi
}

SITE="$(env_value "$RANEW_ETC/ranew.env" APP_URL)"
HOST="$(printf '%s' "$SITE" | sed -e 's#^https\?://##' -e 's#/.*$##')"
MAP_ROOT="$(env_value "$RANEW_ETC/caddy.env" RANEW_MAP_ROOT)"

# ── services ──
for u in ranew-web ranew-worker caddy; do check "service $u is running" systemctl is-active --quiet "$u"; done
check "PostgreSQL accepts connections on loopback" pg_ready
for u in ranew-web ranew-worker caddy ranew-backup.timer; do check "$u starts at boot" systemctl is-enabled --quiet "$u"; done
check "health endpoint answers ok on loopback" health_ok

# ── nothing but 22, 80 and 443 listens on a public address ──
PUBLIC_TCP="$(ss -H -ltn | awk '$4 !~ /^(127\.|\[::1\])/ {n = split($4, a, ":"); print a[n]}' | sort -un | tr '\n' ' ')"
EXTRA="$(printf '%s' "$PUBLIC_TCP" | tr ' ' '\n' | grep -vxE '22|80|443|' | tr '\n' ' ')"
if [ -z "$EXTRA" ]; then pass "public TCP listeners: ${PUBLIC_TCP:-none}"; else fail "unexpected public TCP listeners on port(s) $EXTRA"; fi
for p in "$RANEW_WEB_PORT" 8791 "$RANEW_PG_PORT"; do
  if ss -H -ltn "sport = :$p" | awk '$4 !~ /^(127\.|\[::1\])/' | grep -q .; then fail "port $p is listening on a non-loopback address"; else pass "port $p is loopback-only or closed"; fi
done

# ── configuration ──
[ "$(env_value "$RANEW_ETC/ranew.env" COOKIE_SECURE)" = "1" ] && pass "COOKIE_SECURE=1" || fail "COOKIE_SECURE is not 1"
case "$SITE" in https://*) pass "APP_URL is https ($HOST)" ;; *) fail "APP_URL is not https: $SITE" ;; esac
[ "$(stat -c '%a %U' "$RANEW_ETC/admin.env")" = "600 root" ] && pass "admin.env is root-only" || fail "admin.env must be mode 600 owned by root"
if runuser -u "$RANEW_USER" -- test -r "$RANEW_ETC/admin.env"; then fail "the service user can read admin.env"; else pass "the service user cannot read admin.env"; fi
if [ -n "$(find "$(current_release)" -maxdepth 1 -name '.env*' ! -name '.env.example' -size +1k 2>/dev/null)" ]; then fail "the release folder contains a non-placeholder .env file"; else pass "no secrets in the release folder"; fi
check "worker answers its own health check on loopback" curl -fsS --max-time 5 http://127.0.0.1:8791/health
check "worker refuses work without the shared secret" sh -c "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X POST http://127.0.0.1:8791/analyse)\" = 401 ]"
check "newest backup is less than 36 hours old" sh -c "[ -n \"\$(find '$RANEW_BACKUPS' -mindepth 1 -maxdepth 1 -type d -name '20*' -mmin -2160 | head -n 1)\" ]"

# ── through the public name ──
if [ "$LOCAL_ONLY" -eq 1 ]; then
  skip "public checks (--local-only)"
else
  H="$(mktemp)"; trap 'rm -f "$H"' EXIT
  # These requests go to Caddy on this host under the public name (--resolve), so they prove the certificate,
  # the redirect and the headers without depending on the instance being able to reach its own public
  # address. That the site is reachable from outside is shown by opening it from another device.
  pcurl() { curl --resolve "$HOST:443:127.0.0.1" --resolve "$HOST:80:127.0.0.1" "$@"; }
  CODE="$(pcurl -sS -o /dev/null -D "$H" -w '%{http_code}' --max-time 15 "$SITE/api/health" 2>/dev/null)"
  [ "$CODE" = 200 ] && pass "https://$HOST/api/health answers 200 with a trusted certificate (asked on this host)" || fail "https://$HOST/api/health answered $CODE on this host (no certificate yet? journalctl -u caddy -n 50)"
  grep -qi '^strict-transport-security: max-age=31536000' "$H" && pass "HSTS header present" || fail "HSTS header missing"
  grep -qi '^cache-control:.*no-store' "$H" && pass "API response is not cacheable" || fail "API response lacks Cache-Control no-store"
  REDIR="$(pcurl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 15 "http://$HOST/" 2>/dev/null)"
  case "$REDIR" in 30?\ https://*) pass "http:// redirects to https://" ;; *) fail "http:// did not redirect to https:// ($REDIR)" ;; esac

  pcurl -sS -o /dev/null -D "$H" --max-time 15 "$SITE/sign-in" 2>/dev/null
  grep -qi '^cache-control:.*\(no-store\|private\)' "$H" && pass "sign-in page is not publicly cacheable" || fail "sign-in page lacks a private/no-store Cache-Control"
  if grep -qi '^set-cookie:' "$H"; then
    grep -i '^set-cookie:' "$H" | grep -qvi 'secure' && fail "a cookie was set without the Secure attribute" || pass "cookies carry the Secure attribute"
  else
    skip "no cookie is set before signing in; check the Secure attribute by hand after signing in (runbook)"
  fi

  # A hashed build asset must be cacheable for a long time; take the first one the sign-in page refers to.
  ASSET="$(pcurl -sS --max-time 15 "$SITE/sign-in" 2>/dev/null | grep -o '/_next/static/[^"'"'"' )]*\.\(js\|css\)' | sort -u | sed -n 1p)"
  if [ -n "$ASSET" ]; then
    pcurl -sS -o /dev/null -D "$H" --max-time 15 "$SITE$ASSET" 2>/dev/null
    grep -qi '^cache-control:.*immutable' "$H" && pass "hashed asset is cached long-term ($ASSET)" || fail "hashed asset lacks an immutable Cache-Control ($ASSET)"
  else
    skip "no /_next/static asset found on the sign-in page"
  fi

  # The map: every public map file, and a byte-range request against a tile archive when there is one.
  MAPS="$(cd "$MAP_ROOT" 2>/dev/null && find . -type f \( -path './map/*' -o -name '*.pmtiles' \) | sed 's#^\./#/#' | sort)"
  if [ -z "$MAPS" ]; then
    skip "no map file under $MAP_ROOT"
  else
    while IFS= read -r m; do
      CODE="$(pcurl -sS -o /dev/null -D "$H" -w '%{http_code}' --max-time 15 "$SITE$m" 2>/dev/null)"
      [ "$CODE" = 200 ] && pass "map file $m answers 200" || fail "map file $m answered $CODE"
      case "$m" in
        *.pmtiles)
          CODE="$(pcurl -sS -o /dev/null -D "$H" -w '%{http_code}' --max-time 15 -H 'Range: bytes=0-16383' "$SITE$m" 2>/dev/null)"
          if [ "$CODE" = 206 ] && grep -qi '^content-range: bytes 0-16383/' "$H" && ! grep -qi '^content-encoding:' "$H"; then
            pass "Range request on $m answers 206 with Content-Range and no compression"
          else
            fail "Range request on $m answered $CODE (need 206, Content-Range, no Content-Encoding)"
          fi ;;
      esac
    done <<< "$MAPS"
    printf '%s\n' "$MAPS" | grep -q '\.pmtiles$' || skip "no .pmtiles archive is deployed, so the byte-range check did not run (the map is a single JSON file)"
  fi
fi

cat <<'TXT'

Not checked by this script; do these by hand (docs/deploy-oracle.md, "Verification"):
  - from another device: the site opens at its public name (DNS, Oracle security list and host firewall all in place)
  - on a phone: open the site, sign in, allow the camera on the Identify page, take and upload a photo
  - after signing in: the session cookie shows Secure and HttpOnly in the browser's developer tools
  - save a care log, reboot the instance (sudo reboot), and find the log and its photo again afterwards
  - sudo /opt/ranew/ops/restore.sh --test
TXT
[ "$FAILS" -eq 0 ] && { echo "ALL CHECKS PASSED"; exit 0; }
echo "$FAILS CHECK(S) FAILED"; exit 1
