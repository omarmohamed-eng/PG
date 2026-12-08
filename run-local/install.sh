#!/usr/bin/env bash
# DigiTell Ops — run on your own Mac/Linux computer (needs Docker Desktop).
#   curl -fsSL https://raw.githubusercontent.com/omarmohamed-eng/pg/digitell-ops/run-local/install.sh | bash
set -euo pipefail
DIR="$HOME/DigiTell-Ops"; ZIP=https://github.com/omarmohamed-eng/pg/archive/refs/heads/digitell-ops.zip
command -v docker >/dev/null || { echo "Install Docker Desktop first: https://www.docker.com/products/docker-desktop/"; exit 1; }
docker info >/dev/null 2>&1 || { echo "Start Docker Desktop, then run this again."; exit 1; }
echo "== Downloading the latest code"
TMP=$(mktemp -d); curl -fsSL "$ZIP" -o "$TMP/src.zip"; (cd "$TMP" && unzip -q src.zip)
SRC=$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1); mkdir -p "$DIR"; cp -R "$SRC"/. "$DIR"/; rm -rf "$TMP"
cd "$DIR"
if [ ! -f .env.local ]; then
  if docker volume inspect digitell-local_dbdata >/dev/null 2>&1; then
    echo "Existing DigiTell data was found but its settings file (.env.local) is missing."; echo "Restore .env.local, or delete the old data on purpose with: docker volume rm digitell-local_dbdata"; exit 1
  fi
  read -r -p "Your email (first admin): " EMAIL </dev/tty
  umask 077
  printf "POSTGRES_PASSWORD=%s\nAPP_ENCRYPTION_KEY=%s\nPUBLIC_URL=http://localhost:3000\nBOOTSTRAP_ADMIN_EMAIL=%s\n" "$(openssl rand -hex 24)" "$(openssl rand -base64 32)" "$EMAIL" > .env.local
fi
echo "== Building and starting (first time takes a few minutes)"
BUILD_FLAG=--build; [ -n "${SKIP_BUILD:-}" ] && BUILD_FLAG=--no-build
docker compose --env-file .env.local up -d "$BUILD_FLAG"
for _ in $(seq 1 90); do curl -fsS http://localhost:3000/healthz >/dev/null 2>&1 && break; sleep 2; done
curl -fsS http://localhost:3000/healthz >/dev/null || { echo "The app did not answer; run: docker compose logs web"; exit 1; }
LINK=$(docker compose --env-file .env.local logs web 2>&1 | grep -o 'http://localhost:3000/invite/[A-Za-z0-9_-]*' | tail -1 || true)
echo; echo "DigiTell Ops is running: http://localhost:3000"
echo "Start it again later with: cd ~/DigiTell-Ops && docker compose --env-file .env.local up -d"
OPEN=$(command -v open || command -v xdg-open || echo true)
if [ -n "$LINK" ]; then echo "Opening your one-time admin link..."; "$OPEN" "$LINK" >/dev/null 2>&1 || echo "Admin link: $LINK"; else "$OPEN" http://localhost:3000 >/dev/null 2>&1 || true; fi
