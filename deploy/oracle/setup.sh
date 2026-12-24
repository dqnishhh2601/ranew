#!/usr/bin/env bash
# One-time (and safely repeatable) preparation of an Ubuntu 24.04 ARM64 host for Ranew.
#
#   sudo RANEW_HOSTNAME=cats.example.org ./setup.sh
#
# Run it from an unpacked copy of deploy/oracle/. It installs packages, creates the service user and
# folders, writes configuration with secrets generated on the host, installs the systemd units, the
# Caddyfile and the firewall rules. It does not deploy the app (deploy.sh does) and it never touches
# anything in the Oracle console.
#
# NOT EXECUTED BY ITS AUTHOR. It was written on a Windows machine with no Ubuntu or ARM64 host, VM or
# container available. `bash -n` passes; every step below is unverified until it runs on a real host.
# Read it before running it, keep your SSH session open, and test a second SSH login before you log out.
#
# Optional settings (environment):
#   RANEW_HOSTNAME     public name for HTTPS. Required on the first run.
#   RANEW_DEMO_MODE    1 to offer the fictional demo accounts (default 0)
#   RANEW_PG_REPO      pgdg (default: PostgreSQL's own apt repository, same major version the tests ran on)
#                      or ubuntu (the distribution's PostgreSQL 16, not what the tests ran on)
#   RANEW_PG_MAJOR     PostgreSQL major version with RANEW_PG_REPO=pgdg (default 18)
#   NODE_VERSION       exact Node.js version such as 24.20.0 (default: the newest 24.x)
#   RANEW_ALLOW_OTHER_HOST=1   run on something that is not Ubuntu 24.04 arm64 (rehearsal on a VM)
set -euo pipefail
umask 022

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/oracle/lib.sh
. "$HERE/lib.sh"
need_root

RANEW_PG_REPO="${RANEW_PG_REPO:-pgdg}"
RANEW_PG_MAJOR="${RANEW_PG_MAJOR:-18}"
RANEW_DEMO_MODE="${RANEW_DEMO_MODE:-0}"
case "$RANEW_DEMO_MODE" in 0|1) ;; *) die "RANEW_DEMO_MODE must be 0 or 1" ;; esac
case "$RANEW_PG_MAJOR" in *[!0-9]*|"") die "RANEW_PG_MAJOR must be a number" ;; esac
export DEBIAN_FRONTEND=noninteractive

for f in lib.sh ranew.env.example ranew-admin.env.example ranew-web.service ranew-worker.service ranew-backup.service \
         ranew-backup.timer caddy-ranew.conf journald-ranew.conf postgresql-ranew.conf Caddyfile backup.sh restore.sh deploy.sh rollback.sh ops.sh verify.sh; do
  [ -f "$HERE/$f" ] || die "missing $f next to setup.sh; copy the whole deploy/oracle folder"
done

# ───────────────────────── 0. what are we running on ─────────────────────────
# shellcheck disable=SC1091
. /etc/os-release
ARCH="$(dpkg --print-architecture)"
if [ "${ID:-}" != "ubuntu" ] || [ "${VERSION_ID:-}" != "24.04" ] || [ "$ARCH" != "arm64" ]; then
  [ "${RANEW_ALLOW_OTHER_HOST:-0}" = "1" ] || die "this is ${ID:-?} ${VERSION_ID:-?} on $ARCH, not Ubuntu 24.04 on arm64. Set RANEW_ALLOW_OTHER_HOST=1 to rehearse elsewhere."
  warn "running on ${ID:-?} ${VERSION_ID:-?} $ARCH: a rehearsal, not the target"
fi
case "$ARCH" in
  arm64) NODE_ARCH=arm64 ;;
  amd64) NODE_ARCH=x64 ;;
  *) die "no Node.js build is selected for $ARCH" ;;
esac
log "host: ${PRETTY_NAME:-unknown}, $ARCH, $(nproc) CPU(s), $(awk '/MemTotal/ {printf "%.1f GiB", $2/1048576}' /proc/meminfo) memory"

# ───────────────────────── 1. packages ─────────────────────────
log "installing packages"
apt-get update -q
echo "iptables-persistent iptables-persistent/autosave_v4 boolean true" | debconf-set-selections
echo "iptables-persistent iptables-persistent/autosave_v6 boolean true" | debconf-set-selections
apt-get install -y -q --no-install-recommends ca-certificates curl xz-utils tar openssl iproute2 iptables iptables-persistent postgresql-common caddy

if [ "$RANEW_PG_REPO" = "pgdg" ]; then
  # The helper ships with Ubuntu's own postgresql-common package and adds apt.postgresql.org with its signing key.
  [ -f /etc/apt/sources.list.d/pgdg.sources ] || [ -f /etc/apt/sources.list.d/pgdg.list ] || /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
  apt-get install -y -q --no-install-recommends "postgresql-${RANEW_PG_MAJOR}"
else
  apt-get install -y -q --no-install-recommends postgresql
  RANEW_PG_MAJOR="$(ls /etc/postgresql | sort -n | tail -n 1)"
  warn "using Ubuntu's PostgreSQL ${RANEW_PG_MAJOR}; the app's tests ran on PostgreSQL 18"
fi
PG_CONF_DIR="/etc/postgresql/${RANEW_PG_MAJOR}/main"
[ -d "$PG_CONF_DIR" ] || die "expected a PostgreSQL cluster at $PG_CONF_DIR"

# ───────────────────────── 2. Node.js 24 from nodejs.org, checksum-verified ─────────────────────────
install_node() {
  local base="https://nodejs.org/dist" dir sums file sha tmp
  if [ -n "${NODE_VERSION:-}" ]; then dir="$base/v${NODE_VERSION}"; else dir="$base/latest-v24.x"; fi
  tmp="$(mktemp -d)"
  curl -fsSL "$dir/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  file="$(awk -v a="linux-${NODE_ARCH}.tar.xz" '!f && index($2, a) && $2 ~ /^node-v24\./ {print $2; f = 1}' "$tmp/SHASUMS256.txt")"
  sha="$(awk -v f="$file" '$2 == f {print $1}' "$tmp/SHASUMS256.txt")"
  [ -n "$file" ] && [ -n "$sha" ] || die "could not find a linux-${NODE_ARCH} build in $dir/SHASUMS256.txt"
  local name="${file%.tar.xz}"
  if [ -x "/opt/${name}/bin/node" ]; then
    log "Node.js ${name} already installed"
  else
    log "downloading ${file}"
    curl -fsSL "$dir/$file" -o "$tmp/$file"
    echo "${sha}  $tmp/$file" | sha256sum -c - >/dev/null || die "checksum mismatch for $file"
    tar -xJf "$tmp/$file" -C /opt
  fi
  for b in node npm npx; do ln -sfn "/opt/${name}/bin/$b" "/usr/local/bin/$b"; done
  rm -rf "$tmp"
  case "$("$NODE_BIN" --version)" in v24.*) ;; *) die "expected Node.js 24, got $("$NODE_BIN" --version)" ;; esac
  log "Node.js $("$NODE_BIN" --version) ($("$NODE_BIN" -p 'process.arch'))"
}
install_node

# ───────────────────────── 3. service user and folders ─────────────────────────
if ! id -u "$RANEW_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$RANEW_HOME" --create-home --shell /usr/sbin/nologin "$RANEW_USER"
  log "created system user $RANEW_USER (no login shell, no sudo)"
fi
install -d -m 0750 -o "$RANEW_USER" -g "$RANEW_USER" "$RANEW_HOME"
for d in storage models data next-cache npm-cache; do install -d -m 0700 -o "$RANEW_USER" -g "$RANEW_USER" "$RANEW_HOME/$d"; done
install -d -m 0755 -o root -g root "$RANEW_ROOT" "$RANEW_ROOT/releases" "$RANEW_ROOT/ops"
install -d -m 0750 -o root -g "$RANEW_USER" "$RANEW_ETC"
install -d -m 0700 -o root -g root "$RANEW_BACKUPS"
for f in lib.sh backup.sh restore.sh deploy.sh rollback.sh ops.sh verify.sh; do install -m 0755 -o root -g root "$HERE/$f" "$RANEW_ROOT/ops/$f"; done
for f in ranew.env.example ranew-admin.env.example Caddyfile; do install -m 0644 -o root -g root "$HERE/$f" "$RANEW_ROOT/ops/$f"; done

# Loopback alias used only in the admin connection string (see ranew-admin.env.example for why).
grep -qE '^127\.0\.0\.1[[:space:]]+.*\branew-db\b' /etc/hosts || echo "127.0.0.1 ranew-db" >> /etc/hosts

# ───────────────────────── 4. configuration and secrets, generated here ─────────────────────────
secret() { openssl rand -hex 24; }   # 192 bits, only [0-9a-f]: safe inside a URL and a sed replacement
if [ ! -f "$RANEW_ETC/ranew.env" ] || [ ! -f "$RANEW_ETC/admin.env" ]; then
  [ ! -f "$RANEW_ETC/ranew.env" ] && [ ! -f "$RANEW_ETC/admin.env" ] || die "only one of ranew.env / admin.env exists in $RANEW_ETC; restore the other from your records or remove both to start again"
  [ -n "${RANEW_HOSTNAME:-}" ] || die "set RANEW_HOSTNAME to the public name of this site (see docs/deploy-oracle.md, 'A name for the site')"
  case "$RANEW_HOSTNAME" in *[!A-Za-z0-9.-]*|"") die "RANEW_HOSTNAME must be a bare host name such as cats.example.org" ;; esac
  APP_PW="$(secret)"; AUTH_PW="$(secret)"; ADMIN_PW="$(secret)"; WORKER_SECRET="$(secret)"
  ( umask 077
    sed -e "s/__APP_DB_PASSWORD__/${APP_PW}/" -e "s/__AUTH_DB_PASSWORD__/${AUTH_PW}/" -e "s/__WORKER_SECRET__/${WORKER_SECRET}/" \
        -e "s/__HOSTNAME__/${RANEW_HOSTNAME}/" -e "s/__DEMO_MODE__/${RANEW_DEMO_MODE}/" "$HERE/ranew.env.example" > "$RANEW_ETC/ranew.env"
    sed -e "s/__APP_DB_PASSWORD__/${APP_PW}/" -e "s/__AUTH_DB_PASSWORD__/${AUTH_PW}/" -e "s/__ADMIN_DB_PASSWORD__/${ADMIN_PW}/" \
        "$HERE/ranew-admin.env.example" > "$RANEW_ETC/admin.env" )
  unset APP_PW AUTH_PW ADMIN_PW WORKER_SECRET
  log "wrote $RANEW_ETC/ranew.env and $RANEW_ETC/admin.env with secrets generated on this host"
else
  log "keeping the existing $RANEW_ETC/ranew.env and admin.env"
fi
chown root:"$RANEW_USER" "$RANEW_ETC/ranew.env"; chmod 0640 "$RANEW_ETC/ranew.env"
chown root:root "$RANEW_ETC/admin.env"; chmod 0600 "$RANEW_ETC/admin.env"
if grep -v '^[[:space:]]*#' "$RANEW_ETC/ranew.env" "$RANEW_ETC/admin.env" | grep -q '__[A-Z_]\{3,\}__'; then die "a placeholder was left unreplaced in $RANEW_ETC"; fi

SITE_HOST="$(env_value "$RANEW_ETC/ranew.env" APP_URL | sed -e 's#^https\?://##' -e 's#/.*$##')"
[ -n "$SITE_HOST" ] || die "APP_URL in $RANEW_ETC/ranew.env has no host"
if [ -n "${RANEW_HOSTNAME:-}" ] && [ "$RANEW_HOSTNAME" != "$SITE_HOST" ]; then
  warn "RANEW_HOSTNAME=$RANEW_HOSTNAME differs from APP_URL ($SITE_HOST) in ranew.env; keeping $SITE_HOST. Edit ranew.env and caddy.env together to change it."
fi
if [ ! -f "$RANEW_ETC/caddy.env" ]; then
  printf 'RANEW_HOSTNAME=%s\nRANEW_MAP_ROOT=%s\n' "$SITE_HOST" "$RANEW_ROOT/current/public" > "$RANEW_ETC/caddy.env"
fi
chown root:root "$RANEW_ETC/caddy.env"; chmod 0644 "$RANEW_ETC/caddy.env"

# ───────────────────────── 5. PostgreSQL: loopback only, sized for this host ─────────────────────────
install -m 0644 -o root -g root "$HERE/postgresql-ranew.conf" "$PG_CONF_DIR/conf.d/ranew.conf"
systemctl enable --now "postgresql@${RANEW_PG_MAJOR}-main.service" >/dev/null 2>&1 || systemctl enable --now postgresql
systemctl restart "postgresql@${RANEW_PG_MAJOR}-main.service"
for _ in $(seq 1 30); do pg_ready && break; sleep 1; done
pg_ready || die "PostgreSQL did not come up on 127.0.0.1:${RANEW_PG_PORT}"
LISTEN="$(psql_super -At -c 'show listen_addresses' postgres)"
[ "$LISTEN" = "localhost" ] || die "PostgreSQL listen_addresses is '$LISTEN', expected 'localhost'"

# Admin login for migrations and operator scripts. The password travels in the environment of psql
# (\getenv), never on a command line where other users could read it.
RANEW_ADMIN_PW="$(env_value "$RANEW_ETC/admin.env" DATABASE_URL_ADMIN | sed -e 's#^[a-z]*://ranew_admin:##' -e 's#@.*$##')"
[ -n "$RANEW_ADMIN_PW" ] || die "could not read the admin password from $RANEW_ETC/admin.env"
export RANEW_ADMIN_PW
psql_super postgres <<'SQL'
\getenv pw RANEW_ADMIN_PW
select 'create role ranew_admin login superuser' where not exists (select 1 from pg_roles where rolname = 'ranew_admin') \gexec
alter role ranew_admin with login superuser password :'pw';
-- The app's own bootstrap (scripts/lib/dbadmin.ts) creates and configures the three application roles.
-- ranew_owner is created here only so the database can be created with the same encoding and collation
-- the tests ran on; bootstrap finds both already present and carries on.
select 'create role ranew_owner nologin' where not exists (select 1 from pg_roles where rolname = 'ranew_owner') \gexec
SQL
unset RANEW_ADMIN_PW
if [ -z "$(psql_super -At -c "select 1 from pg_database where datname = '${RANEW_DB}'" postgres)" ]; then
  if [ "$RANEW_PG_MAJOR" -ge 17 ]; then
    psql_super -c "create database ${RANEW_DB} owner ranew_owner template template0 encoding 'UTF8' locale_provider builtin builtin_locale 'C.UTF-8' lc_collate 'C' lc_ctype 'C'" postgres
  else
    psql_super -c "create database ${RANEW_DB} owner ranew_owner template template0 encoding 'UTF8' locale 'C.UTF-8'" postgres
  fi
  log "created empty database ${RANEW_DB} (UTF8, C.UTF-8)"
fi

# ───────────────────────── 6. services ─────────────────────────
install -m 0644 -o root -g root "$HERE/ranew-web.service" "$HERE/ranew-worker.service" "$HERE/ranew-backup.service" "$HERE/ranew-backup.timer" /etc/systemd/system/
install -d -m 0755 /etc/systemd/system/caddy.service.d /etc/systemd/journald.conf.d
install -m 0644 -o root -g root "$HERE/caddy-ranew.conf" /etc/systemd/system/caddy.service.d/ranew.conf
install -m 0644 -o root -g root "$HERE/journald-ranew.conf" /etc/systemd/journald.conf.d/ranew.conf
systemctl daemon-reload
systemctl restart systemd-journald
systemctl enable ranew-web.service ranew-worker.service >/dev/null   # started by deploy.sh once there is a release
systemctl enable --now ranew-backup.timer >/dev/null

# ───────────────────────── 7. Caddy ─────────────────────────
install -d -m 0750 -o caddy -g caddy /var/log/caddy
if [ -f /etc/caddy/Caddyfile ] && ! cmp -s "$HERE/Caddyfile" /etc/caddy/Caddyfile; then
  cp -p /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.before-ranew.$(date -u +%Y%m%dT%H%M%SZ)"
fi
install -m 0644 -o root -g root "$HERE/Caddyfile" /etc/caddy/Caddyfile
( set -a; . "$RANEW_ETC/caddy.env"; set +a; caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null ) || die "caddy rejected /etc/caddy/Caddyfile; nothing was restarted"
systemctl enable caddy >/dev/null
systemctl restart caddy

# ───────────────────────── 8. host firewall: 22, 80, 443 and nothing else ─────────────────────────
# Oracle's Ubuntu images ship iptables rules that end in a REJECT. Rules are inserted before that line and
# nothing is flushed (flushing can cut the instance off from its boot volume). ufw is not used for the same reason.
# This is the host's own filter; the subnet's security list in the Oracle console must allow 80 and 443 too.
# (awk reads to the end on purpose: with pipefail, exiting early would make the pipeline fail.)
first_reject() { "$1" -L INPUT --line-numbers -n | awk '!found && ($2 == "REJECT" || $2 == "DROP") {print $1; found = 1}'; }
allow() {  # allow <iptables|ip6tables> <rule…>
  local cmd="$1" at; shift
  "$cmd" -C INPUT "$@" 2>/dev/null && return 0
  at="$(first_reject "$cmd")"
  if [ -n "$at" ]; then "$cmd" -I INPUT "$at" "$@"; else "$cmd" -A INPUT "$@"; fi
}
allow iptables -i lo -j ACCEPT
allow iptables -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
allow iptables -p icmp -j ACCEPT
allow iptables -p tcp --dport 22 -j ACCEPT
allow iptables -p tcp --dport 80 -j ACCEPT
allow iptables -p tcp --dport 443 -j ACCEPT
allow iptables -p udp --dport 443 -j ACCEPT   # HTTP/3
INPUT_POLICY="$(iptables -S INPUT | awk 'NR == 1 {print $3}')"
if [ -z "$(first_reject iptables)" ] && [ "$INPUT_POLICY" != "DROP" ]; then
  iptables -A INPUT -j REJECT --reject-with icmp-host-prohibited
  log "added a closing REJECT rule to the IPv4 INPUT chain"
fi
# IPv6: only open the web ports where a closing rule already exists; a new IPv6 policy is not imposed here.
if command -v ip6tables >/dev/null 2>&1 && [ -n "$(first_reject ip6tables)" ]; then
  allow ip6tables -p tcp --dport 80 -j ACCEPT
  allow ip6tables -p tcp --dport 443 -j ACCEPT
  allow ip6tables -p udp --dport 443 -j ACCEPT
fi
netfilter-persistent save >/dev/null 2>&1 || warn "could not save the firewall rules; they will be lost at reboot"

# ───────────────────────── 9. what is listening ─────────────────────────
log "listening sockets that are not loopback-only (expected: 22, 80, 443):"
ss -H -ltnu | awk '$5 !~ /^(127\.|\[::1\]|localhost)/ {print "    " $1 " " $5}' | sort -u
PUBLIC_EXTRA="$(ss -H -ltn | awk '$4 !~ /^(127\.|\[::1\])/ {n=split($4,a,":"); print a[n]}' | sort -un | grep -vxE '22|80|443' || true)"
[ -z "$PUBLIC_EXTRA" ] || warn "unexpected public TCP listeners on port(s): $(echo "$PUBLIC_EXTRA" | tr '\n' ' ')"

log "setup finished. Next: sudo $RANEW_ROOT/ops/deploy.sh <ranew-source.tar.gz>   (docs/deploy-oracle.md, 'First deploy')"
