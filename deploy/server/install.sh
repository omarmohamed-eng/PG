#!/usr/bin/env bash
# DigiTell Ops installer for a root server. Usage:
#   curl -fsSL https://raw.githubusercontent.com/omarmohamed-eng/pg/digitell-ops/deploy/server/install.sh | bash -s -- ADMIN_EMAIL [DOMAIN]
# With DOMAIN (e.g. ops.example.com) it uses a Cloudflare named tunnel and asks for the tunnel token on this server.
# It also asks (hidden) for a read-only Asana token. Tokens are stored only in /opt/digitell-ops.env (mode 600).
# Safe to re-run (updates code, keeps data and secrets). Secrets are generated here and stay on this server.
set -euo pipefail
ADMIN_EMAIL="${1:-}"; DOMAIN="${2:-}"
DIR=/opt/digitell-ops; REPO=https://github.com/omarmohamed-eng/pg.git; BRANCH=digitell-ops
ENVF=/opt/digitell-ops.env
say() { printf '\n== %s\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }

say "Checking tools"
command -v git >/dev/null || { apt-get update -y && apt-get install -y git; }
command -v curl >/dev/null || { apt-get update -y && apt-get install -y curl; }
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
docker compose version >/dev/null 2>&1 || { apt-get update -y && apt-get install -y docker-compose-plugin; }

say "Getting the code ($BRANCH)"
if [ -d "$DIR/.git" ]; then git -C "$DIR" fetch --depth 1 origin "$BRANCH" && git -C "$DIR" reset --hard FETCH_HEAD
else git clone --depth 1 -b "$BRANCH" "$REPO" "$DIR"; fi

say "Secrets (generated on this server, file mode 600)"
umask 077
if [ ! -f "$ENVF" ]; then
  { echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"; echo "APP_ENCRYPTION_KEY=$(openssl rand -base64 32)"; echo "PUBLIC_URL=http://localhost"; } > "$ENVF"
fi
set_kv() { grep -v "^$1=" "$ENVF" > "$ENVF.tmp" || true; echo "$1=$2" >> "$ENVF.tmp"; mv "$ENVF.tmp" "$ENVF"; chmod 600 "$ENVF"; }
[ -n "$ADMIN_EMAIL" ] && set_kv BOOTSTRAP_ADMIN_EMAIL "$ADMIN_EMAIL"

cd "$DIR/deploy/server"
C="docker compose --env-file $ENVF -f compose.yml"
busy() { ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$1\$"; }
TTY=${DIGITELL_TTY:-/dev/tty}
ask_secret() { # $1 key, $2 prompt — read hidden from the terminal, never from arguments or chat
  if ! grep -q "^$1=." "$ENVF"; then
    if [ -r "$TTY" ]; then
      local v=""
      printf '%s' "$2" > "$TTY"; read -r -s v < "$TTY" || v=""; echo > "$TTY"
      if [ -n "$v" ]; then set_kv "$1" "$v"; fi
    fi
  fi
  return 0   # Enter (nothing typed) skips the question; it must never stop the installer
}
MODE=tunnel
if [ -n "$DOMAIN" ]; then
  ask_secret CF_TUNNEL_TOKEN "Cloudflare tunnel token (Zero Trust > Networks > Tunnels; hidden, Enter to skip): "
  if grep -q '^CF_TUNNEL_TOKEN=.' "$ENVF"; then MODE=cftunnel; set_kv DOMAIN "$DOMAIN"; set_kv PUBLIC_URL "https://$DOMAIN"
  elif busy 443; then echo "No tunnel token and port 443 is in use: using a temporary Cloudflare URL instead."
  else MODE=caddy; set_kv DOMAIN "$DOMAIN"; set_kv PUBLIC_URL "https://$DOMAIN"; fi
fi
ask_secret ASANA_ACCESS_TOKEN "Asana read-only token for live sync (hidden, Enter to skip): "

say "Building and starting (first build takes a few minutes)"
$C build app
$C up -d db app

URL=""
if [ "$MODE" = cftunnel ]; then
  $C --profile cftunnel up -d cftunnel
  URL="https://$DOMAIN"
elif [ "$MODE" = tunnel ]; then
  $C --profile tunnel up -d tunnel
  for _ in $(seq 1 60); do URL=$($C logs tunnel 2>&1 | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1 || true); [ -n "$URL" ] && break; sleep 2; done
  [ -n "$URL" ] || { echo "Tunnel did not start; check: $C logs tunnel"; exit 1; }
  set_kv PUBLIC_URL "$URL"
  $C up -d app   # restart app with its public URL
else
  $C --profile caddy up -d caddy
  URL="https://$DOMAIN"
fi

say "Waiting for the app"
for _ in $(seq 1 90); do curl -fsS http://127.0.0.1:3010/healthz >/dev/null 2>&1 && break; sleep 2; done
curl -fsS http://127.0.0.1:3010/healthz >/dev/null || { echo "App is not healthy; check: $C logs app"; exit 1; }

say "Team roster (15 people) and data mode"
if grep -q '^ASANA_ACCESS_TOKEN=.' "$ENVF"; then $C exec -T app node dist/src/scripts/seed-roster.js --live < /dev/null; else $C exec -T app node dist/src/scripts/seed-roster.js < /dev/null; fi

say "Daily database backup at 02:15 (keeps 14 days in $DIR-backups)"
cat > /etc/cron.d/digitell-backup <<CRON
15 2 * * * root mkdir -p $DIR-backups && cd $DIR/deploy/server && docker compose --env-file $ENVF -f compose.yml exec -T db pg_dump -U digitell -Fc digitell < /dev/null > $DIR-backups/digitell-\$(date +\%F).dump && find $DIR-backups -name '*.dump' -mtime +14 -delete
CRON

sleep 3
LINK=$($C logs app 2>&1 | grep -o 'https\?://[^ ]*/invite/[A-Za-z0-9_-]*' | tail -1 || true)
echo
echo "=============================================================="
echo " DigiTell Ops is running:  $URL"
[ -n "$LINK" ] && echo " First admin (single use, 24h, do not share): $LINK"
[ "$MODE" = tunnel ] && echo " Note: the trycloudflare URL is temporary; re-run this script if it changes."
echo "=============================================================="
