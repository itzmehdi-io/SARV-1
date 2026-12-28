#!/usr/bin/env bash
#
# One-line installer for camp-attendance.
#
#   curl -fsSL https://raw.githubusercontent.com/mhm-hossein/camp-attendance/main/install.sh \
#     | sudo bash -s -- --domain example.com --email you@example.com
#
# What it does, in order:
#   1. installs the prerequisites (git, nginx, certbot, build tools, Node 22+)
#   2. clones the repository to /srv/camp-attendance and installs dependencies
#   3. builds the app
#   4. installs the `sarv` menu to /usr/local/bin/sarv
#   5. runs `sarv setup` — service user, systemd unit, nginx vhost, TLS
#      certificate with automatic renewal, database migrations, health check
#
# After that, day-to-day operations are `sarv` (menu), `sarv update`,
# `sarv status`, `sarv backup`, `sarv domain <new>` and `sarv uninstall`.
#
# Options:
#   --domain NAME      public hostname (required)
#   --email ADDR       address Let's Encrypt registers (optional)
#   --admin-user NAME  first administrator (prompted when omitted)
#   --admin-pass PWD   administrator password  (prompted when omitted)
#   --repo URL         git URL to clone (default: this repository)
#   --branch NAME      branch to track (default: main)
#   --port N           internal port for the app (default: 3000)
#   --no-cert          skip certificate issuance (behind an existing proxy)
#   --skip-deps        do not touch packages (prerequisites already present)
#   --restore FILE     restore this backup archive instead of starting empty
#                      (without it, an interactive install asks first)
#   --no-restore       do not ask about a backup; start with an empty database
set -euo pipefail

REPO_URL="${CAMP_REPO:-https://github.com/mhm-hossein/camp-attendance.git}"
BRANCH="main"
DOMAIN=""
EMAIL=""
PORT="3000"
NO_CERT=0
SKIP_DEPS=0
ADMIN_USER=""
ADMIN_PASS=""
RESTORE=""
NO_RESTORE=0
REPO_DIR="/srv/camp-attendance"

log()  { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

# Piped from curl, $0 is the shell rather than this file, so the help text is
# written out here instead of being scraped from the header comment.
usage() {
  cat <<'USAGE'
camp-attendance — one-line installer

  curl -fsSL https://raw.githubusercontent.com/mhm-hossein/camp-attendance/main/install.sh \
    | sudo bash -s -- --domain example.com --email you@example.com

Options:
  --domain NAME      public hostname (required)
  --email ADDR       address Let's Encrypt registers (optional)
  --admin-user NAME  first administrator (prompted when omitted)
  --admin-pass PWD   administrator password  (prompted when omitted)
  --repo URL         git URL to clone (default: this repository)
  --branch NAME      branch to track (default: main)
  --port N           internal port for the app (default: 3000)
  --no-cert          skip certificate issuance (behind an existing proxy)
  --skip-deps        do not touch packages (prerequisites already present)
  --restore FILE     restore this backup archive instead of starting empty
  --no-restore       do not ask about a backup; start empty

Day-to-day afterwards: sarv | sarv update | sarv status | sarv backup | sarv doctor
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --domain)   DOMAIN="${2:?--domain needs a value}"; shift 2 ;;
    --email)    EMAIL="${2:?--email needs a value}"; shift 2 ;;
    --repo)     REPO_URL="${2:?--repo needs a value}"; shift 2 ;;
    --branch)   BRANCH="${2:?--branch needs a value}"; shift 2 ;;
    --port)     PORT="${2:?--port needs a value}"; shift 2 ;;
    --no-cert)  NO_CERT=1; shift ;;
    --skip-deps) SKIP_DEPS=1; shift ;;
    --admin-user) ADMIN_USER="${2:?--admin-user needs a value}"; shift 2 ;;
    --admin-pass) ADMIN_PASS="${2:?--admin-pass needs a value}"; shift 2 ;;
    --restore)  RESTORE="${2:?--restore needs a backup file}"; shift 2 ;;
    --no-restore) NO_RESTORE=1; shift ;;
    -h|--help)  usage; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "run as root: curl -fsSL … | sudo bash -s -- --domain example.com"
[ -n "$DOMAIN" ]  || die "--domain is required (e.g. --domain camp.example.com)"
DOMAIN="$(printf '%s' "$DOMAIN" | sed -E 's#^https?://##; s#[/:].*$##')"
# Fail before installing anything if the backup to restore is not there.
[ -z "$RESTORE" ] || [ -f "$RESTORE" ] || die "backup file not found: $RESTORE"

# ------------------------------------------------------------- prerequisites

install_deps() {
  log "installing prerequisites"

  if command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq --no-install-recommends \
      git curl ca-certificates nginx certbot python3-certbot-nginx \
      python3 make g++ pkg-config >/dev/null
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y -q git curl nginx certbot python3-certbot-nginx \
      gcc-c++ make python3 >/dev/null
  elif command -v yum >/dev/null 2>&1; then
    yum install -y -q git curl nginx certbot python2-certbot-nginx \
      gcc-c++ make python3 >/dev/null
  else
    die "no supported package manager (apt/dnf/yum) — install git, nginx, certbot, make, g++ and Node 22+ yourself, then re-run with --skip-deps"
  fi

  systemctl enable --now nginx >/dev/null 2>&1 || true
}

install_node() {
  local have=""
  have="$(command -v node >/dev/null 2>&1 && node -p 'process.versions.node' || echo 0.0.0)"
  # 22.18 is what package.json declares in `engines`.
  if [ "$(printf '%s\n%s\n' "22.18.0" "$have" | sort -V | head -1)" = "22.18.0" ]; then
    log "Node $have already present"
    return 0
  fi

  log "installing Node 22 (found $have)"
  if command -v apt-get >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null 2>&1
    apt-get install -y -qq nodejs >/dev/null
  elif command -v dnf >/dev/null 2>&1; then
    curl -fsSL https://rpm.nodesource.com/setup_22.x | bash - >/dev/null 2>&1
    dnf install -y -q nodejs >/dev/null
  else
    die "cannot install Node automatically — install Node 22.18+ and re-run with --skip-deps"
  fi

  command -v node >/dev/null 2>&1 || die "Node installation did not produce a node binary"
  log "Node $(node -p 'process.versions.node') installed"
}

# ------------------------------------------------------------------ workflow

clone_repo() {
  if [ -d "$REPO_DIR/.git" ]; then
    log "repository already present at $REPO_DIR — fetching"
    git -C "$REPO_DIR" fetch --all --quiet
    git -C "$REPO_DIR" checkout "$BRANCH" --quiet 2>/dev/null || true
    git -C "$REPO_DIR" merge --ff-only "@{u}" --quiet 2>/dev/null \
      || warn "could not fast-forward; keeping the local tree as it is"
  else
    log "cloning $REPO_URL ($BRANCH)"
    mkdir -p "$(dirname "$REPO_DIR")"
    git clone --quiet --branch "$BRANCH" "$REPO_URL" "$REPO_DIR"
  fi
}

build_app() {
  log "installing dependencies"
  cd "$REPO_DIR"
  if [ -f package-lock.json ]; then npm ci --silent; else npm install --silent; fi

  log "building"
  npm run build >/dev/null
  log "build complete"
}

install_cli() {
  install -m 755 "$REPO_DIR/deploy/sarv.mjs" /usr/local/bin/sarv
  log "installed the sarv menu → /usr/local/bin/sarv"
}

# ------------------------------------------------------- first administrator
# A fresh database has no accounts, so the site would come up looking healthy
# while nobody could sign in. Ask up front; when the script is piped from
# curl, stdin belongs to the script, so the prompt reads /dev/tty directly —
# and pressing Enter simply defers to the printed instruction afterwards.
# /dev/tty is a device node on every Linux box, even with no terminal behind
# it (docker, cloud-init, ssh without -t). Opening it there fails with ENXIO —
# and under `set -e` that aborts the whole install — so probe that it can
# actually be opened (the idiom tests read access; prompts only read anyway).
has_tty() { ( : < /dev/tty ) 2>/dev/null; }

# ------------------------------------------------------------ backup restore
# `sarv uninstall --backup` leaves one archive in /root. Ask about it before
# anything is installed, so a reinstall can bring the old data back instead
# of silently starting empty. Non-interactive installs never ask: they use
# --restore, or start empty.
if [ -z "$RESTORE" ] && [ "$NO_RESTORE" -eq 0 ] && has_tty; then
  detected_backup="$(ls -1t /root/camp-attendance-backup-*.tar.gz 2>/dev/null | head -1 || true)"
  if [ -n "$detected_backup" ]; then
    printf 'Backup found: %s\nRestore it? [y/N]: ' "$detected_backup" > /dev/tty
  else
    printf 'Do you have a backup to restore? [y/N]: ' > /dev/tty
  fi
  read -r restore_answer < /dev/tty || restore_answer=""
  case "$restore_answer" in
    y|Y|yes|YES)
      if [ -n "$detected_backup" ]; then
        printf 'Backup file [%s]: ' "$detected_backup" > /dev/tty
      else
        printf 'Backup file path: ' > /dev/tty
      fi
      read -r RESTORE < /dev/tty || RESTORE=""
      RESTORE="${RESTORE:-$detected_backup}"
      [ -n "$RESTORE" ] && [ -f "$RESTORE" ] || die "backup file not found: ${RESTORE:-<empty>}"
      ;;
  esac
fi

# A restored database already has its administrators; only a fresh one
# needs the first-admin prompt.
if [ -z "$RESTORE" ] && [ -z "$ADMIN_USER" ] && [ -z "$ADMIN_PASS" ] && has_tty; then
  printf 'First administrator username [admin]: ' > /dev/tty
  read -r ADMIN_USER < /dev/tty || ADMIN_USER=""
  ADMIN_USER="${ADMIN_USER:-admin}"
  # create-admin rejects passwords under 8 characters; catching that here
  # beats a silent "could not create the administrator" at the end.
  while :; do
    printf 'Password, at least 8 characters (leave empty to set it later): ' > /dev/tty
    stty -echo < /dev/tty 2>/dev/null || true
    read -r ADMIN_PASS < /dev/tty || ADMIN_PASS=""
    stty echo < /dev/tty 2>/dev/null || true
    printf '\n' > /dev/tty
    [ -z "$ADMIN_PASS" ] || [ "${#ADMIN_PASS}" -ge 8 ] && break
    printf 'Too short — at least 8 characters.\n' > /dev/tty
  done
fi

# ---------------------------------------------------------------------- main

echo "=== camp-attendance installer ==="
echo "    domain : $DOMAIN"
echo "    repo   : $REPO_URL ($BRANCH)"
echo "    port   : $PORT"
[ -n "$RESTORE" ] && echo "    restore: $RESTORE"
echo

[ "$SKIP_DEPS" -eq 1 ] && warn "skipping package installation (--skip-deps)" || install_deps
install_node
clone_repo
build_app
install_cli

# Restore before setup, so setup migrates the restored database to the
# current schema and starts the site on the old data. --no-restart because
# the unit does not exist yet; setup creates and starts it.
if [ -n "$RESTORE" ]; then
  log "restoring backup $RESTORE"
  bash "$REPO_DIR/deploy/sarv.sh" restore "$RESTORE" --yes --no-restart \
    || die "restore failed — fix the backup file and re-run the installer"
fi

setup_args=(--domain "$DOMAIN" --port "$PORT")
[ -n "$EMAIL" ]     && setup_args+=(--email "$EMAIL")
[ "$NO_CERT" -eq 1 ] && setup_args+=(--no-cert)
[ -n "$ADMIN_USER" ] && setup_args+=(--admin-user "$ADMIN_USER")
[ -n "$RESTORE" ] && setup_args+=(--restored)
# The password rides in the environment, not argv: on argv it is readable
# from `ps aux` for the whole of setup, which is exactly what sarv setup
# promises not to do.
if [ -n "$ADMIN_PASS" ]; then
  export CAMP_ADMIN_PASSWORD="***"
  setup_args+=(--admin-pass-env)
fi

echo
log "running sarv setup"
if bash "$REPO_DIR/deploy/sarv.sh" setup "${setup_args[@]}"; then
  echo
  echo "=== installed ==="
  echo "  site     : https://$DOMAIN"
  echo "  CLI      : sarv (menu) | sarv update | sarv status | sarv backup"
  echo "  logs     : sarv logs -f"
  if [ -z "$ADMIN_PASS" ] && [ -z "$RESTORE" ]; then
    echo
    echo "  ⚠ no administrator yet — create one before signing in:"
    echo "      cd $REPO_DIR && ADMIN_PASSWORD='<password>' \\"
    echo "        node scripts/create-admin.ts <username>"
  fi
else
  echo
  warn "setup finished with warnings — run 'sarv doctor' for details"
  exit 1
fi
