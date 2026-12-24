#!/usr/bin/env bash
#
# camp — operator CLI for a self-hosted camp-attendance server.
#
# Installed to /usr/local/bin/camp by install.sh. Every subcommand is safe to
# re-run; `setup` is the only one that changes system state, and it is
# idempotent (existing user, unit, vhost and certificate are reused).
#
#   sarv setup --domain example.com [--email a@b] [--port 3000] [--no-cert]
#   sarv update            git pull + install + build + migrate + restart
#   sarv status            service, health, certificate, disk
#   sarv backup            snapshot the database, list recent copies
#   sarv cert              renew the certificate now (and reload nginx)
#   sarv logs [-f]         service logs
#   sarv doctor            diagnose the usual failure modes
#   sarv                   interactive menu (status, update, install, repair)
#   sarv help
set -euo pipefail

REPO_DIR="${CAMP_REPO_DIR:-/srv/camp-attendance}"
UNIT="camp-attendance.service"
SERVICE_USER="camp-attendance"
# A fresh server gets node from nodesource at /usr/bin/node; the copy at
# /usr/local/bin/node only exists on machines that were hand-set up, and
# hard-coding it made every migrate, admin creation and doctor check fail.
NODE_BIN="${CAMP_NODE_BIN:-}"
if [ -z "$NODE_BIN" ]; then
  NODE_BIN="$(command -v node 2>/dev/null || true)"
  [ -n "$NODE_BIN" ] || NODE_BIN="/usr/local/bin/node"
fi
PORT="${CAMP_PORT:-3000}"
NGINX_SITE="/etc/nginx/sites-available/camp-attendance.conf"
NGINX_LINK="/etc/nginx/sites-enabled/camp-attendance.conf"
CERT_DIR="/etc/letsencrypt/live"

# ---------------------------------------------------------------- helpers ---

log()  { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

need_root() { [ "$(id -u)" -eq 0 ] || die "run as root (sudo)"; }

# Migrations run as root, so the database, its -wal/-shm siblings and the
# vault key come out root-owned while the service is unprivileged: without
# this the next write fails and the site goes down on a re-run.
# A server that only backs up when someone remembers to will lose data on
# the day it matters. Daily snapshot at 02:17, well clear of certbot's 03:17.
ensure_backup_schedule() {
  local line="17 2 * * * cd $REPO_DIR && $NODE_BIN scripts/backup-db.ts >> $REPO_DIR/backups/backup.log 2>&1"
  if crontab -l 2>/dev/null | grep -q 'scripts/backup-db.ts'; then
    log "daily backup already scheduled"
  else
    (crontab -l 2>/dev/null; echo "$line") | crontab -
    log "daily backup scheduled at 02:17"
  fi
}

hand_back_data() {
  chown -R "$SERVICE_USER:$SERVICE_USER" "$REPO_DIR/data" 2>/dev/null || true
  chmod 700 "$REPO_DIR/data" 2>/dev/null || true
}


node_version() {
  "$NODE_BIN" -p 'process.versions.node' 2>/dev/null || echo "0.0.0"
}

version_ge() { # version_ge a b  -> a >= b
  [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -1)" = "$2" ]
}

domain_of() { # first origin of a possibly comma-separated list, then strip scheme/port
  # PUBLIC_ORIGIN now carries both schemes so a --no-cert install still passes
  # the CSRF check; taking the whole string would yield "a.com,http".
  printf '%s' "${1%%,*}" | sed -E 's#^https?://##; s#[/:].*$##'
}

site_running() {
  systemctl is-active --quiet "$UNIT" 2>/dev/null
}

health_url() { printf 'http://127.0.0.1:%s/' "$PORT"; }

http_code() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$1" 2>/dev/null || echo 000
}

# -------------------------------------------------------------- subcommands --

cmd_setup() {
  need_root
  local domain="" email="" skip_cert=0 admin_user="" admin_pass=""

  while [ $# -gt 0 ]; do
    case "$1" in
      --domain)   domain="${2:?--domain needs a value}"; shift 2 ;;
      --email)    email="${2:?--email needs a value}"; shift 2 ;;
      --port)     PORT="${2:?--port needs a value}"; shift 2 ;;
      --no-cert)  skip_cert=1; shift ;;
      --no-migrate) shift ;;   # accepted for install.sh compatibility
      --admin-user) admin_user="${2:?--admin-user needs a value}"; shift 2 ;;
      --admin-pass) admin_pass="${2:?--admin-pass needs a value}"; shift 2 ;;
      --admin-pass-env) shift ;;   # value arrives via CAMP_ADMIN_PASSWORD
      *) die "setup: unknown option $1" ;;
    esac
  done

  [ -n "$domain" ] || die "setup: --domain is required"
  domain="$(domain_of "$domain")"
  [ -d "$REPO_DIR/.git" ] || die "repository not found at $REPO_DIR"

  log "installing for $domain (port $PORT)"

  # --- unprivileged service user -------------------------------------------
  if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
    useradd --system --home "$REPO_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
    log "created system user $SERVICE_USER"
  fi
  mkdir -p "$REPO_DIR/data" "$REPO_DIR/backups"
  # The key file, WAL and database all live in data/; nothing else is written.
  chown -R "$SERVICE_USER:$SERVICE_USER" "$REPO_DIR/data"
  chmod 700 "$REPO_DIR/data" "$REPO_DIR/backups" 2>/dev/null || true

  # --- node on a path the service can actually reach ------------------------
  # The unit runs unprivileged with ProtectHome=yes, so a node binary that
  # lives under /root (or is a symlink into it) will not resolve. Ship a real
  # copy somewhere world-readable instead.
  if [ -x "$NODE_BIN" ] && [ -L "$NODE_BIN" ]; then
    local target
    target="$(readlink -f "$NODE_BIN")"
    case "$target" in
      /root/*)
        cp -f "$target" "$NODE_BIN.new"
        chmod 755 "$NODE_BIN.new"
        mv -f "$NODE_BIN.new" "$NODE_BIN"
        log "replaced $NODE_BIN symlink with a real copy (it pointed into /root)"
        ;;
    esac
  fi

  # --- systemd unit ---------------------------------------------------------
  install -m 644 "$REPO_DIR/deploy/$UNIT" "/etc/systemd/system/$UNIT"
  # Only a --no-cert install serves plain HTTP, so only that one may list an
  # http origin; keeping it on a certified install would let a downgrade
  # satisfy the CSRF check.
  local origin_list="https://$domain"
  [ "$skip_cert" -eq 1 ] && origin_list="https://$domain,http://$domain"

  # Point the unit at this server's port and pin the origin the CSRF guard
  # and generated links use. Both lines are rewritten in place, so re-running
  # setup with a different domain or port updates them instead of appending.
  sed -i \
    -e "s#^Environment=PORT=.*#Environment=PORT=$PORT#" \
    -e "s#^Environment=PUBLIC_ORIGIN=.*#Environment=PUBLIC_ORIGIN=$origin_list#" \
    "/etc/systemd/system/$UNIT"
  if ! grep -q '^Environment=PUBLIC_ORIGIN=' "/etc/systemd/system/$UNIT"; then
    sed -i "/^Environment=PORT=/a Environment=PUBLIC_ORIGIN=$origin_list" \
      "/etc/systemd/system/$UNIT"
  fi
  systemctl daemon-reload
  # Enabled, not started yet: the database is migrated first so the very first
  # boot of a fresh install finds its tables instead of erroring.
  systemctl enable "$UNIT" >/dev/null 2>&1 || true
  log "systemd unit installed and enabled"

  # --- database -------------------------------------------------------------
  if [ -f "$REPO_DIR/scripts/migrate.ts" ]; then
    (cd "$REPO_DIR" && "$NODE_BIN" scripts/migrate.ts >/dev/null) \
      && log "database migrations applied" \
      || warn "migrations reported a problem — check 'sarv logs'"
  fi

  # --- first administrator --------------------------------------------------
  # A fresh database has no accounts at all, so without this step the site
  # comes up looking healthy while nobody can sign in. The password travels
  # through ADMIN_PASSWORD so it never lands in `ps` or shell history.
  local secret="${admin_pass:-${CAMP_ADMIN_PASSWORD:-}}"
  # --admin-pass-env leaves admin_pass empty and puts the value in the
  # environment instead, so testing admin_pass here silently skipped account
  # creation on a fresh install that used it.
  if [ -n "$admin_user" ] && [ -n "$secret" ]; then
    if [ -n "$secret" ] && (cd "$REPO_DIR" && ADMIN_PASSWORD="***" \
        "$NODE_BIN" scripts/create-admin.ts "$admin_user" >/dev/null 2>&1); then
      log "administrator '$admin_user' ready"
    else
      warn "could not create the administrator — run: sarv logs"
    fi
  else
    warn "no administrator yet — the site will load but no one can sign in."
    warn "create one with:  cd $REPO_DIR && ADMIN_PASSWORD='<password>' $NODE_BIN scripts/create-admin.ts <username>"
  fi

  # Both scripts above run as root; the service is unprivileged (UMask 0077)
  # and only data/ is writable to it, so hand the files — the database
  # together with any -wal/-shm siblings and the vault key — back to it.
  chown -R "$SERVICE_USER:$SERVICE_USER" "$REPO_DIR/data"
  chmod 700 "$REPO_DIR/data" 2>/dev/null || true

  # The vhost passes $connection_upgrade, which only exists if nginx loads
  # the map that defines it. The snippet ships in deploy/ but nothing
  # installed it, so `nginx -t` failed on a fresh server with an unknown
  # variable and setup stopped before the certificate was ever requested.
  install -m 644 "$REPO_DIR/deploy/nginx-connection-upgrade.conf" \
    /etc/nginx/conf.d/00-connection-upgrade.conf
  log "nginx websocket map installed"

  # --- nginx vhost ----------------------------------------------------------
  write_vhost "$domain" "$PORT"
  nginx -t >/dev/null 2>&1 || die "nginx configuration test failed"
  systemctl reload nginx
  log "nginx vhost installed for $domain"

  # --- TLS ------------------------------------------------------------------
  if [ "$skip_cert" -eq 0 ]; then
    issue_cert "$domain" "$email"
  else
    warn "skipping certificate issuance (--no-cert)"
  fi

  # --- start / restart -------------------------------------------------------
  # `restart` rather than `enable --now`: on a re-run the unit or the schema
  # may have changed under the running process. On a fresh install this is
  # the first start, now that the database and the admin account exist.
  systemctl restart "$UNIT" >/dev/null 2>&1 \
    || warn "could not start $UNIT — run 'sarv logs'"

  # --- verify ---------------------------------------------------------------
  # The process needs a moment to bind the port, so poll instead of checking
  # once; a slow first boot must not read as a failed install.
  local code="" tries=0
  while [ "$tries" -lt 15 ]; do
    code="$(http_code "$(health_url)")"
    [ "$code" = "200" ] && break
    sleep 1
    tries=$((tries + 1))
  done
  if [ "$code" = "200" ]; then
    log "site is up (HTTP 200) on $(health_url)"
  else
    warn "site returned HTTP $code — run 'sarv doctor' and 'sarv logs'"
    return 1
  fi

  if [ "$skip_cert" -eq 0 ] && [ -f "$CERT_DIR/$domain/fullchain.pem" ]; then
    log "certificate installed for $domain"
  fi
  ensure_backup_schedule

  log "done — open https://$domain"
}

write_vhost() {
  local domain="$1" port="$2"
  # A fresh server has no certificate yet, and nginx refuses to start a
  # vhost whose ssl_certificate is missing — which would abort setup at
  # `nginx -t` before certbot ever gets a chance to run. Write the 443
  # block only once the files are on disk; certbot adds its own on the
  # first issuance, and a re-run then restores ours.
  # With no certificate there is nothing on 443 to redirect to, so --no-cert
  # (or a failed issuance) would send every visitor into a dead port. Serve
  # the app over plain HTTP instead and let certbot add the redirect later.
  local root_block
  if [ -f "$CERT_DIR/$domain/fullchain.pem" ]; then
    root_block='        return 301 https://$host$request_uri;'
  else
    root_block="$(cat <<LOC
        proxy_pass http://127.0.0.1:$port;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_cache_bypass \$http_upgrade;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        client_max_body_size 8m;
LOC
)"
  fi
  local ssl_block=""
  if [ -f "$CERT_DIR/$domain/fullchain.pem" ]; then
    ssl_block="$(cat <<SSL
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name $domain;

    ssl_certificate     $CERT_DIR/$domain/fullchain.pem;
    ssl_certificate_key $CERT_DIR/$domain/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    # Cloudflare's real-IP snippet is optional; include it only when the site
    # really is proxied through Cloudflare (see deploy/nginx-cloudflare-realip.conf).
    # include /etc/nginx/snippets/cloudflare-realip.conf;

    client_max_body_size 8m;

    location /.well-known/acme-challenge/ {
        root /var/www/html;
    }

    location / {
        proxy_pass http://127.0.0.1:$port;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
        # The live board is a quiet socket; nginx's default 60s would cut it
        # between the client's 30s pings.
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
SSL
)"
  fi
  cat > "$NGINX_SITE" <<EOF
# Managed by camp (deploy/sarv.sh). Re-run \`sarv setup --domain $domain\` to
# regenerate; edits made by hand will be overwritten.
server {
    listen 80;
    listen [::]:80;
    server_name $domain;

    # Certbot's webroot; keep the path even when the cert already exists so
    # renewals and HTTP-01 challenges always have somewhere to land.
    location /.well-known/acme-challenge/ {
        root /var/www/html;
    }

    location / {
$root_block
    }
}
$ssl_block

EOF
  ln -sfn "$NGINX_SITE" "$NGINX_LINK"
}

issue_cert() {
  local domain="$1" email="$2"

  # Make sure the HTTP-01 challenge is reachable before asking Let's Encrypt.
  local challenge
  challenge="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 \
    "http://$domain/.well-known/acme-challenge/probe" || echo 000)"
  case "$challenge" in
    404|200) : ;;   # path exists, nothing there — exactly what we want
    *) warn "http://$domain/.well-known/acme-challenge/ returned $challenge" ;;
  esac

  if ! command -v certbot >/dev/null 2>&1; then
    warn "certbot is not installed; skipping certificate issuance"
    return 0
  fi

  local args=(--nginx --non-interactive --agree-tos --redirect)
  [ -n "$email" ] && args+=(--email "$email") || args+=(--register-unsafely-without-email)

  if [ ! -f "$CERT_DIR/$domain/fullchain.pem" ]; then
    certbot --nginx "${args[@]}" -d "$domain" \
      || die "certificate issuance failed — check DNS points at this server"
    log "certificate issued for $domain"
  else
    log "certificate already present for $domain"
  fi

  ensure_renewal
}

ensure_renewal() {
  # certbot ships a systemd timer on Debian/Ubuntu; fall back to cron so no
  # distribution is left without automatic renewal.
  if systemctl list-unit-files certbot.timer >/dev/null 2>&1 \
     && systemctl list-unit-files | grep -q '^certbot.timer'; then
    systemctl enable --now certbot.timer >/dev/null 2>&1 || true
    log "certbot.timer enabled (auto-renewal)"
  fi

  # A deploy hook reloads nginx after every successful renewal, however it was
  # triggered (timer, cron or `sarv cert`).
  local conf="/etc/letsencrypt/renewal-hooks/deploy/sarv.sh-nginx.sh"
  mkdir -p /etc/letsencrypt/renewal-hooks/deploy
  printf '#!/bin/sh\nsystemctl reload nginx\n' > "$conf"
  chmod 755 "$conf"

  if ! crontab -l 2>/dev/null | grep -q 'certbot renew'; then
    (crontab -l 2>/dev/null; echo "17 3 * * * certbot renew --quiet") | crontab -
    log "added certbot renewal cron (17 03:00 daily)"
  else
    log "certbot renewal already scheduled"
  fi
}

cmd_update() {
  need_root
  [ -d "$REPO_DIR/.git" ] || die "repository not found at $REPO_DIR"
  cd "$REPO_DIR"

  local before after
  before="$(git rev-parse --short HEAD)"
  git fetch --all --quiet
  git merge --ff-only '@{u}' --quiet || die "local changes block the update — inspect 'git status' in $REPO_DIR"
  after="$(git rev-parse --short HEAD)"

  if [ "$before" = "$after" ]; then
    log "already up to date ($after)"
  else
    log "updated $before → $after"
  fi

  log "installing dependencies"
  if [ -f package-lock.json ]; then npm ci --silent; else npm install --silent; fi

  log "building"
  npm run build >/dev/null

  log "backing up before migrating"
  # Continuing without a snapshot is how a bad migration becomes
  # unrecoverable: the schema moves and nothing can be restored from.
  "$NODE_BIN" scripts/backup-db.ts >/dev/null \
    || die "backup failed — refusing to migrate without a snapshot (see 'sarv logs')"

  log "applying migrations"
  if ! "$NODE_BIN" scripts/migrate.ts >/dev/null; then
    hand_back_data
    # Restarting onto a half-migrated schema takes the site down for
    # something a backup can undo — stop here and say so.
    die "migrations failed — a snapshot is in $REPO_DIR/backups; nothing was restarted"
  fi
  hand_back_data

  systemctl restart "$UNIT"
  sleep 3

  local code
  code="$(http_code "$(health_url)")"
  [ "$code" = "200" ] && log "restarted, site is up (HTTP 200)" \
                      || die "restarted but the site returned HTTP $code"
}

cmd_status() {
  printf 'service   : %s\n' "$(systemctl is-active "$UNIT" 2>/dev/null || echo unknown)"
  printf 'enabled   : %s\n' "$(systemctl is-enabled "$UNIT" 2>/dev/null || echo unknown)"
  printf 'health    : HTTP %s on %s\n' "$(http_code "$(health_url)")" "$(health_url)"
  printf 'commit    : %s\n' "$(git -C "$REPO_DIR" rev-parse --short HEAD 2>/dev/null || echo '?')"
  printf 'node      : %s\n' "$(node_version)"

  local unit_file="/etc/systemd/system/$UNIT"
  local origin domain=""
  origin="$(grep -oP '(?<=^Environment=PUBLIC_ORIGIN=).*' "$unit_file" 2>/dev/null || true)"
  domain="$(domain_of "${origin:-}")"
  if [ -n "$domain" ]; then
    local pem="$CERT_DIR/$domain/fullchain.pem"
    if [ -f "$pem" ]; then
      printf 'cert      : %s\n' "$(openssl x509 -enddate -noout -in "$pem" 2>/dev/null | cut -d= -f2)"
    else
      printf 'cert      : none for %s\n' "$domain"
    fi
    printf 'site      : https://%s → HTTP %s\n' "$domain" "$(http_code "https://$domain")"
  fi

  printf 'disk      : %s\n' "$(df -h "$REPO_DIR" | awk 'NR==2{print $4" free ("$5" used)"}')"
  printf 'backups   : %s\n' "$(ls -1t "$REPO_DIR"/backups/*.db 2>/dev/null | wc -l) file(s), latest: $(ls -1t "$REPO_DIR"/backups/*.db 2>/dev/null | head -1 | xargs -r basename)"
}

cmd_backup() {
  need_root
  cd "$REPO_DIR"
  "$NODE_BIN" scripts/backup-db.ts
}

cmd_cert() {
  need_root
  if ! command -v certbot >/dev/null 2>&1; then
    die "certbot is not installed"
  fi
  certbot renew --quiet
  systemctl reload nginx
  ensure_renewal
  log "certificate renewal attempted and nginx reloaded"
}

cmd_logs() {
  if [ "${1:-}" = "-f" ]; then
    journalctl -u "$UNIT" -f
  else
    journalctl -u "$UNIT" -n 100 --no-pager
  fi
}

cmd_doctor() {
  local bad=0
  check() { # check <label> <ok?> <hint>
    if [ "$2" = "1" ]; then printf '  \033[1;32m✓\033[0m %s\n' "$1"
    else printf '  \033[1;31m✗\033[0m %s — %s\n' "$1" "$3"; bad=1; fi
  }

  echo "sarv doctor"
  check "systemd unit active" \
    "$(site_running && echo 1 || echo 0)" "systemctl status $UNIT"
  check "node >= 22.18" \
    "$(version_ge "$(node_version)" "22.18.0" && echo 1 || echo 0)" \
    "install Node 22.18+ (currently $(node_version))"
  check "node is reachable to the service user" \
    "$([ -x "$NODE_BIN" ] && [ ! -L "$NODE_BIN" ] && echo 1 || echo 0)" \
    "$NODE_BIN is a symlink or missing — sarv setup fixes this"
  check "nginx running" \
    "$(systemctl is-active --quiet nginx && echo 1 || echo 0)" "systemctl start nginx"
  # The vhost may have been written by `sarv setup` or by hand; what matters is
  # that some enabled server block actually answers for this server's origin.
  local unit_file="/etc/systemd/system/$UNIT" origin domain=""
  origin="$(grep -oP '(?<=^Environment=PUBLIC_ORIGIN=).*' "$unit_file" 2>/dev/null || true)"
  domain="$(domain_of "${origin:-}")"
  check "nginx serves ${domain:-<origin>}" \
    "$(if [ -n "$domain" ] && grep -qs "server_name.*$domain" /etc/nginx/sites-enabled/* 2>/dev/null; then echo 1; else echo 0; fi)" \
    "sarv setup --domain $domain"
  check "database writable by $SERVICE_USER" \
    "$([ -O "$REPO_DIR/data" ] || [ "$(stat -c %U "$REPO_DIR/data" 2>/dev/null)" = "$SERVICE_USER" ] && echo 1 || echo 0)" \
    "chown -R $SERVICE_USER:$SERVICE_USER $REPO_DIR/data"
  check "site answers HTTP 200" \
    "$([ "$(http_code "$(health_url)")" = "200" ] && echo 1 || echo 0)" "sarv logs"
  check "backup exists (last 14 days)" \
    "$([ -n "$(find "$REPO_DIR/backups" -name '*.db' -mtime -14 2>/dev/null | head -1)" ] && echo 1 || echo 0)" \
    "sarv backup"

  local unit_file="/etc/systemd/system/$UNIT" origin domain
  origin="$(grep -oP '(?<=^Environment=PUBLIC_ORIGIN=).*' "$unit_file" 2>/dev/null || true)"
  domain="$(domain_of "${origin:-}")"
  if [ -n "$domain" ] && [ -f "$CERT_DIR/$domain/fullchain.pem" ]; then
    local days left
    days=$(( ( $(date -d "$(openssl x509 -enddate -noout -in "$CERT_DIR/$domain/fullchain.pem" | cut -d= -f2)" +%s) - $(date +%s) ) / 86400 ))
    left=14
    check "certificate valid for $days more day(s)" \
      "$([ "$days" -gt "$left" ] && echo 1 || echo 0)" "sarv cert"
  fi
  [ "$bad" -eq 0 ] && log "no problems found" || return 1
}

cmd_help() {
  # Print the leading comment block only — everything from line 2 up to the
  # first line that is not a comment. A fixed line range would eventually run
  # past the header into executable code.
  awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0"
}

# ---------------------------------------------------------------- dispatch ---

cmd="${1:-help}"
[ $# -gt 0 ] && shift || true

case "$cmd" in
  setup)   cmd_setup "$@" ;;
  update)  cmd_update "$@" ;;
  status)  cmd_status "$@" ;;
  backup)  cmd_backup "$@" ;;
  cert)    cmd_cert "$@" ;;
  logs)    cmd_logs "$@" ;;
  doctor)   cmd_doctor "$@" ;;
  help|-h|--help) cmd_help ;;
  *) die "unknown command: $cmd (try 'sarv help')" ;;
esac
