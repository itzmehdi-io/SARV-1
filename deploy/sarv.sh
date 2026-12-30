#!/usr/bin/env bash
#
# sarv — operator CLI for a self-hosted camp-attendance server.
#
# The interactive menu (deploy/sarv.mjs) is installed to /usr/local/bin/sarv
# by install.sh and shells out to this engine. `setup` is idempotent
# (existing user, unit, vhost and certificate are reused); `uninstall`
# asks before removing anything, and only `--purge` deletes data.
#
#   sarv setup --domain example.com [--email a@b] [--port 3000] [--no-cert]
#   sarv domain example.com  move the site to a new domain (data is kept)
#   sarv update            git pull + install + build + migrate + restart
#   sarv update --check    only report whether a newer commit exists
#   sarv status            service, health, certificate, disk
#   sarv admins            list every admin + roles + active (no passwords)
#   sarv promote-admin <username>
#                          make that admin the primary admin (owner) again —
#                          recovery when nobody who can sign in can manage
#                          administrators (e.g. a hidden owner exists)
#   sarv backup            snapshot the database, list recent copies
#   sarv restore <file>    restore a backup archive (or a plain .db snapshot)
#   sarv cert              renew the certificate now (and reload nginx)
#   sarv logs [-f]         service logs
#   sarv alert             run the health/disk/backup/TLS watchdog now
#   sarv doctor            diagnose the usual failure modes
#   sarv uninstall         remove service, vhost and CLI; data is kept
#   sarv uninstall --backup  back the data up to /root, then remove everything
#   sarv uninstall --purge remove everything, including data and backups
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
# Paths are overridable so `uninstall --dry-run` (and its tests) can point at
# a throwaway tree instead of the real system locations.
NGINX_SITE="${CAMP_NGINX_SITE:-/etc/nginx/sites-available/camp-attendance.conf}"
NGINX_LINK="${CAMP_NGINX_LINK:-/etc/nginx/sites-enabled/camp-attendance.conf}"
CERT_DIR="${CAMP_CERT_DIR:-/etc/letsencrypt/live}"
UNIT_FILE="${CAMP_UNIT_FILE:-/etc/systemd/system/$UNIT}"
CLI_PATH="${CAMP_CLI_PATH:-/usr/local/bin/sarv}"
RENEWAL_HOOK="${CAMP_RENEWAL_HOOK:-/etc/letsencrypt/renewal-hooks/deploy/sarv.sh-nginx.sh}"
# Where `uninstall --backup` leaves its archive: outside the repo, so the
# purge that follows cannot take the only copy of the data with it.
BACKUP_DIR="${CAMP_BACKUP_DIR:-/root}"
# Optional KEY=value file read by the alert cron (Telegram/webhook secrets).
ALERT_ENV_FILE="${CAMP_ALERT_ENV_FILE:-/etc/camp-attendance-alert.env}"

# ---------------------------------------------------------------- helpers ---

log()  { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

need_root() { [ "$(id -u)" -eq 0 ] || die "run as root (sudo)"; }

# Migrations run as root, so the database, its -wal/-shm siblings and the
# vault key come out root-owned while the service is unprivileged: without
# this the next write fails and the site goes down on a re-run.
# Disk, uptime, backup-age and certificate watchdog every five minutes. It
# only logs unless ALERT_TELEGRAM_* / ALERT_WEBHOOK_URL are configured in
# /etc/camp-attendance-alert.env (see deploy/alert.env.example).
ensure_alert_schedule() {
  command -v crontab >/dev/null 2>&1 || { warn "crontab not installed; health alert not scheduled"; return 0; }
  local line="*/5 * * * * set -a; [ -f $ALERT_ENV_FILE ] && . $ALERT_ENV_FILE; set +a; cd $REPO_DIR && PORT=$PORT $NODE_BIN scripts/health-alert.ts >> $REPO_DIR/backups/alert.log 2>&1"
  if crontab -l 2>/dev/null | grep -q 'scripts/health-alert.ts'; then
    log "health/disk alert check already scheduled"
  else
    (crontab -l 2>/dev/null || true; echo "$line") | crontab -
    log "health/disk alert check scheduled every 5 minutes"
  fi
}

# A server that only backs up when someone remembers to will lose data on
# the day it matters. Daily snapshot at 02:17, well clear of certbot's 03:17.
ensure_backup_schedule() {
  command -v crontab >/dev/null 2>&1 || { warn "crontab not installed; daily backup not scheduled"; return 0; }
  local line="17 2 * * * cd $REPO_DIR && $NODE_BIN scripts/backup-db.ts >> $REPO_DIR/backups/backup.log 2>&1"
  if crontab -l 2>/dev/null | grep -q 'scripts/backup-db.ts'; then
    log "daily backup already scheduled"
  else
    (crontab -l 2>/dev/null || true; echo "$line") | crontab -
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

# The domain the installed unit currently serves, or empty when not installed.
current_domain() {
  local origin=""
  origin="$(grep -oP '(?<=^Environment=PUBLIC_ORIGIN=).*' "$UNIT_FILE" 2>/dev/null || true)"
  [ -n "$origin" ] && domain_of "$origin" || true
}

# `uninstall --purge` deletes REPO_DIR recursively. Refuse anything that is
# not plainly this app's own directory, so a stray CAMP_REPO_DIR can never
# turn the command into `rm -rf /` or `rm -rf /srv`.
guard_repo_dir() {
  case "$REPO_DIR" in
    /*/*) : ;;  # absolute and at least two components deep
    *) die "refusing to touch suspicious CAMP_REPO_DIR: $REPO_DIR" ;;
  esac
  case "$REPO_DIR" in
    /|/srv|/etc|/usr|/var|/home|/root) die "refusing to delete $REPO_DIR" ;;
  esac
  if [ -d "$REPO_DIR" ] && [ ! -f "$REPO_DIR/deploy/sarv.sh" ] \
     && [ ! -f "$REPO_DIR/package.json" ]; then
    die "$REPO_DIR does not look like a camp-attendance checkout — refusing"
  fi
}

# Destructive commands ask first. --yes (scripts, the TUI after its own
# confirmation) skips the prompt; without a TTY there is nobody to ask, so
# refuse instead of guessing.
confirm() { # confirm <question> <word-to-type>
  local question="$1" word="$2" answer=""
  [ -t 0 ] || die "not a terminal — re-run with --yes if you really mean it"
  printf '%s\nType %s to continue: ' "$question" "$word" >&2
  read -r answer || true
  [ "$answer" = "$word" ] || die "cancelled"
}

# Drop only the cron lines setup added: the daily backup and the health
# alert for this repo, and the exact certbot renewal line. Everything else
# in the crontab stays.
remove_cron_lines() {
  command -v crontab >/dev/null 2>&1 || return 0
  local current="" filtered=""
  current="$(crontab -l 2>/dev/null || true)"
  [ -n "$current" ] || return 0
  filtered="$(printf '%s\n' "$current" | awk -v repo="$REPO_DIR" '
    index($0, "cd " repo " && ") && index($0, "scripts/backup-db.ts") { next }
    index($0, "cd " repo " && ") && index($0, "scripts/health-alert.ts") { next }
    $0 == "17 3 * * * certbot renew --quiet" { next }
    { print }' || true)"
  if [ "$filtered" != "$current" ]; then
    if [ -n "$filtered" ]; then
      printf '%s\n' "$filtered" | crontab -
    else
      crontab -r 2>/dev/null || true
    fi
    log "removed sarv cron entries"
  fi
}

# -------------------------------------------------------------- subcommands --

cmd_setup() {
  need_root
  local domain="" email="" skip_cert=0 admin_user="" admin_pass="" restored=0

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
      --restored) restored=1; shift ;;  # database came from a backup; admins exist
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
  install -m 644 "$REPO_DIR/deploy/$UNIT" "$UNIT_FILE"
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
    "$UNIT_FILE"
  if ! grep -q '^Environment=PUBLIC_ORIGIN=' "$UNIT_FILE"; then
    sed -i "/^Environment=PORT=/a Environment=PUBLIC_ORIGIN=$origin_list" \
      "$UNIT_FILE"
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
    # Surface create-admin's own error (short password, locked database, …)
    # instead of swallowing it: "could not create" with no reason left the
    # operator guessing while nobody could sign in.
    local admin_err=""
    if admin_err="$(cd "$REPO_DIR" && ADMIN_PASSWORD="$secret" \
        "$NODE_BIN" scripts/create-admin.ts "$admin_user" 2>&1 >/dev/null)"; then
      log "administrator '$admin_user' ready"
    else
      warn "could not create the administrator: ${admin_err:-unknown error}"
      warn "create one with:  cd $REPO_DIR && ADMIN_PASSWORD='your-password' $NODE_BIN scripts/create-admin.ts $admin_user"
    fi
  elif [ "$restored" -eq 1 ]; then
    log "administrator accounts restored from the backup"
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
  if ! systemctl restart "$UNIT"; then
    warn "could not start $UNIT — last log lines:"
    journalctl -u "$UNIT" -n 20 --no-pager >&2 2>/dev/null || true
  fi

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
  ensure_backup_schedule || warn "could not schedule the daily backup"
  ensure_alert_schedule || warn "could not schedule the health alert"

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

  ensure_renewal || warn "could not schedule certificate renewal"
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
  mkdir -p "$(dirname "$RENEWAL_HOOK")"
  printf '#!/bin/sh\nsystemctl reload nginx\n' > "$RENEWAL_HOOK"
  chmod 755 "$RENEWAL_HOOK"

  if ! command -v crontab >/dev/null 2>&1; then
    warn "crontab not installed; certbot renewal relies on its systemd timer"
  elif ! crontab -l 2>/dev/null | grep -q 'certbot renew'; then
    (crontab -l 2>/dev/null || true; echo "17 3 * * * certbot renew --quiet") | crontab -
    log "added certbot renewal cron (17 03:00 daily)"
  else
    log "certbot renewal already scheduled"
  fi
}

cmd_update() {
  local check_only=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --check) check_only=1; shift ;;
      --yes) shift ;;  # accepted for scripts/TUI; update itself never prompts
      *) die "update: unknown option $1" ;;
    esac
  done

  [ -d "$REPO_DIR/.git" ] || die "repository not found at $REPO_DIR"
  cd "$REPO_DIR"

  # `git merge --ff-only '@{u}'` follows whatever branch/upstream this
  # checkout happens to be on. On the wrong branch (or with no upstream)
  # that silently "updates" to the wrong place — or reports "already up
  # to date" — while main on the server stays old and its migrations
  # never run. Say where we are, and refuse anything but main tracking
  # origin/main instead of guessing.
  local branch upstream
  branch="$(git symbolic-ref --quiet --short HEAD || echo '(detached HEAD)')"
  upstream="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || echo '(none)')"

  local before after behind
  before="$(git rev-parse --short HEAD)"
  echo "branch: $branch  upstream: $upstream  HEAD: $before"
  if [ "$branch" != "main" ] || [ "$upstream" != "origin/main" ]; then
    warn "this checkout is not main tracking origin/main — updating it would not install the released code"
    die "refusing to update. Fix it with:  cd $REPO_DIR && git checkout main && git branch --set-upstream-to=origin/main main  — then re-run 'sarv update'"
  fi

  git fetch --all --quiet || die "could not fetch from the remote — check the network"
  behind="$(git rev-list --count 'HEAD..@{u}' 2>/dev/null || echo 0)"

  if [ "$check_only" -eq 1 ]; then
    if [ "$behind" -eq 0 ]; then
      log "already up to date ($before)"
    else
      log "$behind new commit(s) available — run 'sarv update' to install"
      git log --oneline "HEAD..@{u}" | head -10
    fi
    return 0
  fi

  need_root
  git merge --ff-only '@{u}' --quiet || die "local changes block the update — inspect 'git status' in $REPO_DIR"
  after="$(git rev-parse --short HEAD)"

  if [ "$before" = "$after" ]; then
    log "already up to date ($after)"
  else
    log "updated $before → $after"
  fi

  # The menu lives outside the repo at $CLI_PATH, so a pull alone would leave
  # the old TUI in place forever. Refresh it from the tree just pulled.
  if [ -f "$REPO_DIR/deploy/sarv.mjs" ]; then
    install -m 755 "$REPO_DIR/deploy/sarv.mjs" "$CLI_PATH" \
      && log "sarv menu refreshed → $CLI_PATH" \
      || warn "could not refresh the sarv menu at $CLI_PATH"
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
  # Show which migrations ran: hiding this output made a skipped migration
  # indistinguishable from an applied one when diagnosing role repairs.
  if ! "$NODE_BIN" scripts/migrate.ts; then
    hand_back_data
    # Restarting onto a half-migrated schema takes the site down for
    # something a backup can undo — stop here and say so.
    die "migrations failed — a snapshot is in $REPO_DIR/backups; nothing was restarted"
  fi
  hand_back_data

  # Prove what actually landed: the commit now checked out and the
  # migrations recorded in the live database. "Already up to date" plus
  # a migration count/latest makes a skipped update visible at a glance
  # instead of leaving the operator to guess whether a repair ran.
  after="$(git rev-parse --short HEAD)"
  echo "HEAD: $after (branch: main, upstream: origin/main)"
  local db_path="${DATABASE_PATH:-$REPO_DIR/data/camp-attendance.db}"
  local migration_state=""
  migration_state="$(DB_PATH="$db_path" "$NODE_BIN" -e '
    const D = require("better-sqlite3");
    const db = new D(process.env.DB_PATH, { readonly: true });
    const has = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = ? AND name = ?",
    ).get("table", "schema_migrations");
    if (!has) { console.log("migrations: schema_migrations table missing"); }
    else {
      const row = db.prepare(
        "SELECT COUNT(*) AS n, MAX(name) AS latest FROM schema_migrations",
      ).get();
      console.log(`migrations: ${row.n} recorded, latest ${row.latest ?? "(none)"}`);
    }
    db.close();
  ' 2>/dev/null || true)"
  if [ -n "$migration_state" ]; then
    echo "$migration_state"
  else
    warn "could not read migration state from $db_path"
  fi

  systemctl restart "$UNIT"
  sleep 3

  local code
  code="$(http_code "$(health_url)")"
  [ "$code" = "200" ] && log "restarted, site is up (HTTP 200)" \
                      || die "restarted but the site returned HTTP $code"
}

# Move to a new domain without reinstalling: setup rewrites the unit's
# PUBLIC_ORIGIN and the nginx vhost and issues a certificate for the new
# name, while the database, members and backups stay exactly as they are.
# Point the new domain's DNS at this server first, or issuance will fail.
cmd_domain() {
  local domain="${1:-}"
  [ -n "$domain" ] || die "usage: sarv domain example.com [--email a@b] [--no-cert]"
  shift
  cmd_setup --domain "$domain" "$@"
}

# One self-contained archive the next install can restore from: a consistent
# database snapshot, the vault key that decrypts member passwords, and a
# manifest saying where it came from. Sets BACKUP_ARCHIVE to the file made.
# The caller stops the service first, so the snapshot is the final state.
BACKUP_ARCHIVE=""
make_backup_archive() { # make_backup_archive [destination]
  local dest="${1:-}"
  if [ -z "$dest" ]; then
    dest="$BACKUP_DIR/camp-attendance-backup-$(date +%Y%m%d-%H%M%S).tar.gz"
  fi
  case "$dest" in
    "$REPO_DIR"/*) die "backup destination $dest is inside $REPO_DIR, which is about to be deleted" ;;
  esac

  log "backing up the database"
  (cd "$REPO_DIR" && "$NODE_BIN" scripts/backup-db.ts) \
    || die "backup failed — nothing was removed; the service is stopped, restart it with: systemctl start $UNIT"
  local snapshot=""
  snapshot="$(ls -1t "$REPO_DIR"/backups/*.db 2>/dev/null | head -1)"
  [ -n "$snapshot" ] && [ -f "$snapshot" ] \
    || die "backup reported success but no snapshot appeared — nothing was removed"

  local staging=""
  staging="$(mktemp -d)"
  cp "$snapshot" "$staging/camp-attendance.db"
  if [ -f "$snapshot.key" ]; then
    cp "$snapshot.key" "$staging/.password-key"
  elif [ -f "$REPO_DIR/data/.password-key" ]; then
    cp "$REPO_DIR/data/.password-key" "$staging/.password-key"
  else
    warn "no vault key found — member passwords will not decrypt after a restore"
  fi
  {
    echo "camp-attendance backup"
    echo "created: $(date -Is)"
    echo "domain: $(current_domain)"
    echo "commit: $(git -C "$REPO_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
  } > "$staging/manifest.txt"
  chmod 600 "$staging/camp-attendance.db" "$staging/.password-key" 2>/dev/null || true

  mkdir -p "$(dirname "$dest")"
  tar -czf "$dest" -C "$staging" . \
    || { rm -rf "$staging"; die "could not write $dest — nothing was removed"; }
  rm -rf "$staging"
  chmod 600 "$dest"
  tar -tzf "$dest" >/dev/null \
    || die "backup archive $dest does not read back — nothing was removed"
  BACKUP_ARCHIVE="$dest"
  log "backup written to $dest"
}

# Restore a backup archive made by `uninstall --backup` (or a plain .db
# snapshot from `sarv backup`, with its .db.key alongside). The current
# database is snapshotted first, so a restore is itself undoable.
cmd_restore() {
  local source="" yes=0 no_restart=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --yes) yes=1; shift ;;
      --no-restart) no_restart=1; shift ;;
      -*) die "restore: unknown option $1" ;;
      *) [ -z "$source" ] || die "restore: one backup file at a time"; source="$1"; shift ;;
    esac
  done
  [ -n "$source" ] || die "usage: sarv restore <backup.tar.gz|snapshot.db>"
  [ -f "$source" ] || die "backup file not found: $source"
  guard_repo_dir
  need_root

  if [ "$yes" -eq 0 ]; then
    confirm "This replaces the current database with $source (the current one is snapshotted first)." "RESTORE"
  fi

  local staging=""
  staging="$(mktemp -d)"
  # EXIT, not RETURN: a RETURN trap fires on every nested function return
  # and would delete the staging dir mid-restore.
  # shellcheck disable=SC2064  # expand $staging now, it is a local
  trap "rm -rf '$staging'" EXIT

  case "$source" in
    *.tar.gz|*.tgz)
      # Only the three names make_backup_archive writes; anything else in
      # the archive (absolute paths, ../, extra files) is refused outright.
      local entry
      while IFS= read -r entry; do
        case "$entry" in
          ./|./camp-attendance.db|./.password-key|./manifest.txt|\
          camp-attendance.db|.password-key|manifest.txt) : ;;
          *) die "unexpected file in backup archive: $entry" ;;
        esac
      done <<EOF
$(tar -tzf "$source")
EOF
      tar -xzf "$source" -C "$staging" || die "could not extract $source"
      ;;
    *.db)
      cp "$source" "$staging/camp-attendance.db"
      [ -f "$source.key" ] && cp "$source.key" "$staging/.password-key" || true
      ;;
    *) die "not a backup archive or .db snapshot: $source" ;;
  esac

  local restored_db="$staging/camp-attendance.db"
  [ -f "$restored_db" ] || die "no camp-attendance.db inside $source"
  [ "$(head -c 15 "$restored_db")" = "SQLite format 3" ] \
    || die "$source does not contain a SQLite database"
  # Integrity-check before anything is replaced, while the live database is
  # still untouched. Needs the app's dependencies; without them the header
  # check above is all we have, so say so rather than pretend.
  if [ -d "$REPO_DIR/node_modules/better-sqlite3" ]; then
    local integrity=""
    integrity="$(cd "$REPO_DIR" && RESTORE_DB="$restored_db" "$NODE_BIN" -e \
      'const D=require("better-sqlite3");const db=new D(process.env.RESTORE_DB,{readonly:true});console.log(db.pragma("integrity_check")[0].integrity_check);db.close()' \
      2>/dev/null || echo failed)"
    [ "$integrity" = "ok" ] || die "backup database failed its integrity check ($integrity) — nothing was replaced"
    log "backup database integrity ok"
  else
    warn "dependencies not installed yet — skipping the integrity check"
  fi
  [ -f "$staging/manifest.txt" ] && sed 's/^/  /' "$staging/manifest.txt"

  if command -v systemctl >/dev/null 2>&1 && site_running; then
    systemctl stop "$UNIT" || die "could not stop $UNIT"
    log "service stopped"
  fi

  local target="$REPO_DIR/data/camp-attendance.db"
  if [ -f "$target" ]; then
    log "snapshotting the current database first"
    (cd "$REPO_DIR" && "$NODE_BIN" scripts/backup-db.ts >/dev/null) \
      || die "could not snapshot the current database — nothing was replaced"
  fi

  mkdir -p "$REPO_DIR/data"
  rm -f "$target-wal" "$target-shm"
  cp "$restored_db" "$target"
  chmod 600 "$target"
  if [ -f "$staging/.password-key" ]; then
    cp "$staging/.password-key" "$REPO_DIR/data/.password-key"
    chmod 600 "$REPO_DIR/data/.password-key"
    log "vault key restored"
  else
    warn "backup has no vault key — keeping the existing one; member passwords may not decrypt"
  fi
  hand_back_data

  log "applying migrations to the restored database"
  (cd "$REPO_DIR" && "$NODE_BIN" scripts/migrate.ts) \
    || die "migrations failed on the restored database — see 'sarv logs'"
  hand_back_data

  if [ "$no_restart" -eq 0 ] && [ -f "$UNIT_FILE" ] \
     && command -v systemctl >/dev/null 2>&1; then
    systemctl restart "$UNIT" || warn "could not restart $UNIT — run 'sarv logs'"
    sleep 3
    local code=""
    code="$(http_code "$(health_url)")"
    [ "$code" = "200" ] && log "restored, site is up (HTTP 200)" \
                        || warn "restored but the site returned HTTP $code — run 'sarv doctor'"
  fi
  log "done — database restored from $source"
}

cmd_uninstall() {
  local purge=0 yes=0 dry_run=0 backup=0 backup_to=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --purge) purge=1; shift ;;
      # Back the data up outside the repo first, then remove everything:
      # the reinstall can restore from that one archive file.
      --backup) backup=1; purge=1; shift ;;
      --backup-to) backup=1; purge=1; backup_to="${2:?--backup-to needs a path}"; shift 2 ;;
      --yes) yes=1; shift ;;
      --dry-run) dry_run=1; shift ;;
      *) die "uninstall: unknown option $1" ;;
    esac
  done

  guard_repo_dir
  local domain=""
  domain="$(current_domain)"

  # Say exactly what goes and what stays before touching anything; the
  # difference between the two modes is the whole database.
  echo "sarv uninstall${domain:+ — $domain}"
  echo "  removes : systemd service, nginx vhost, sarv CLI, cron entries"
  if [ "$backup" -eq 1 ]; then
    echo "  backs up: database + vault key → ${backup_to:-$BACKUP_DIR/camp-attendance-backup-<date>.tar.gz}"
    echo "  removes : $REPO_DIR (code, database, old backups)"
    echo "  removes : service user $SERVICE_USER${domain:+, certificate for $domain}"
    echo "  keeps   : that one backup archive, nginx, certbot and Node"
  elif [ "$purge" -eq 1 ]; then
    echo "  removes : $REPO_DIR (code, database, backups, vault key)"
    echo "  removes : service user $SERVICE_USER${domain:+, certificate for $domain}"
    echo "  keeps   : nginx, certbot and Node themselves"
  else
    echo "  keeps   : $REPO_DIR (code, database, backups) and the certificate"
    echo "            reinstall later with install.sh, or delete it all with"
    echo "            'sarv uninstall --purge'"
  fi

  if [ "$dry_run" -eq 1 ]; then
    log "dry run — nothing was removed"
    return 0
  fi

  need_root
  if [ "$yes" -eq 0 ]; then
    if [ "$backup" -eq 1 ]; then
      confirm "The data is backed up to one archive file, then everything else is deleted." "BACKUP"
    elif [ "$purge" -eq 1 ]; then
      confirm "This permanently deletes the database and every backup." "DELETE"
    else
      confirm "The site will stop being served. Data in $REPO_DIR is kept." "uninstall"
    fi
  fi

  # Service first, so nothing writes to the database while files disappear —
  # and so the backup snapshot is the final state, not a moment before it.
  if command -v systemctl >/dev/null 2>&1; then
    systemctl disable --now "$UNIT" >/dev/null 2>&1 || true
  fi

  # Backup before removing anything: if it fails, make_backup_archive dies
  # with the install still intact (only stopped) rather than half-deleted.
  if [ "$backup" -eq 1 ]; then
    make_backup_archive "$backup_to"
  fi
  rm -f "$UNIT_FILE"
  if command -v systemctl >/dev/null 2>&1; then
    systemctl daemon-reload >/dev/null 2>&1 || true
    systemctl reset-failed "$UNIT" >/dev/null 2>&1 || true
  fi
  log "service removed"

  rm -f "$NGINX_LINK" "$NGINX_SITE"
  if command -v nginx >/dev/null 2>&1 && nginx -t >/dev/null 2>&1; then
    systemctl reload nginx >/dev/null 2>&1 || true
  fi
  log "nginx vhost removed"

  remove_cron_lines
  rm -f "$RENEWAL_HOOK" "$CLI_PATH"
  log "sarv CLI and cron entries removed"

  if [ "$purge" -eq 0 ]; then
    log "done — data kept in $REPO_DIR"
    return 0
  fi

  if [ -n "$domain" ]; then
    if command -v certbot >/dev/null 2>&1; then
      certbot delete --cert-name "$domain" --non-interactive >/dev/null 2>&1 \
        || warn "could not delete the certificate for $domain via certbot"
    fi
    # Whatever certbot left behind (or all of it, without certbot).
    rm -rf "${CERT_DIR:?}/$domain" \
           "$(dirname "$CERT_DIR")/archive/$domain" \
           "$(dirname "$CERT_DIR")/renewal/$domain.conf"
    log "certificate for $domain removed"
  fi

  # The alert env file holds Telegram/webhook secrets; a full removal
  # (purge or backup-then-remove) must not leave it behind.
  rm -f "$ALERT_ENV_FILE"

  rm -rf "$REPO_DIR"
  log "removed $REPO_DIR"

  if id -u "$SERVICE_USER" >/dev/null 2>&1; then
    userdel "$SERVICE_USER" >/dev/null 2>&1 \
      || warn "could not delete system user $SERVICE_USER"
  fi

  log "done — camp-attendance is fully removed from this server"
  if [ "$backup" -eq 1 ]; then
    echo "  backup  : $BACKUP_ARCHIVE"
    echo "  reinstall and restore it with:"
    echo "    curl -fsSL https://raw.githubusercontent.com/mhm-hossein/camp-attendance/main/install.sh | sudo bash -s -- --domain example.com --restore $BACKUP_ARCHIVE"
    echo "  (or just run the installer — it asks whether you have a backup)"
  else
    echo "  fresh install: curl -fsSL https://raw.githubusercontent.com/mhm-hossein/camp-attendance/main/install.sh | sudo bash -s -- --domain example.com"
  fi
}

cmd_status() {
  printf 'service   : %s\n' "$(systemctl is-active "$UNIT" 2>/dev/null || echo unknown)"
  printf 'enabled   : %s\n' "$(systemctl is-enabled "$UNIT" 2>/dev/null || echo unknown)"
  printf 'health    : HTTP %s on %s\n' "$(http_code "$(health_url)")" "$(health_url)"
  printf 'commit    : %s\n' "$(git -C "$REPO_DIR" rev-parse --short HEAD 2>/dev/null || echo '?')"
  printf 'node      : %s\n' "$(node_version)"

  local unit_file="$UNIT_FILE"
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

# Every admin with both role representations — including an owner the
# panel hides from non-owners, which is exactly the state that makes a
# site look like it has no primary admin. Never prints passwords.
cmd_admins() {
  [ $# -eq 0 ] || die "usage: sarv admins"
  cd "$REPO_DIR"
  "$NODE_BIN" scripts/promote-admin.ts list
}

# Primary-admin recovery: promote one named existing admin to owner in
# admins.role AND admin_roles (and reactivate them), whatever hidden or
# recorded-but-ineffective state the database is in. Idempotent; other
# admins are untouched. Snapshot first, like a migration.
cmd_promote_admin() {
  local username="${1:-}"
  [ -n "$username" ] && [ $# -eq 1 ] \
    || die "usage: sarv promote-admin <username>  (see 'sarv admins' for usernames)"
  need_root
  cd "$REPO_DIR"

  log "backing up before promoting '$username'"
  "$NODE_BIN" scripts/backup-db.ts >/dev/null \
    || die "backup failed — refusing to change admin roles without a snapshot"

  if ! "$NODE_BIN" scripts/promote-admin.ts promote "$username"; then
    hand_back_data
    die "promote-admin failed — nothing was changed (snapshot is in $REPO_DIR/backups)"
  fi
  hand_back_data
  log "'$username' can now sign in and manage administrators (sign out and back in if already signed in)"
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

cmd_alert() {
  cd "$REPO_DIR"
  if [ -f "$ALERT_ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    . "$ALERT_ENV_FILE"
    set +a
  fi
  "$NODE_BIN" scripts/health-alert.ts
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
  local unit_file="$UNIT_FILE" origin domain=""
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

  local unit_file="$UNIT_FILE" origin domain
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
  domain)  cmd_domain "$@" ;;
  update)  cmd_update "$@" ;;
  uninstall) cmd_uninstall "$@" ;;
  restore) cmd_restore "$@" ;;
  status)  cmd_status "$@" ;;
  admins)  cmd_admins "$@" ;;
  promote-admin) cmd_promote_admin "$@" ;;
  backup)  cmd_backup "$@" ;;
  cert)    cmd_cert "$@" ;;
  alert)   cmd_alert "$@" ;;
  logs)    cmd_logs "$@" ;;
  doctor)   cmd_doctor "$@" ;;
  help|-h|--help) cmd_help ;;
  *) die "unknown command: $cmd (try 'sarv help')" ;;
esac
