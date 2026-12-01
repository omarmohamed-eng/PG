#!/usr/bin/env bash
# Safe update of DigiTell Ops on the server. Usage:  bash /opt/digitell-ops/deploy/server/update.sh [commit]
#  - takes a database backup first and checks it is readable
#  - updates the code, rebuilds, and restarts ONLY the app container (about 20-40 s of downtime)
#  - never touches the database volume, the tunnels, the env file or OpenClaw
#  - with a commit id it switches to that version instead (rollback)
set -Eeuo pipefail
# Everything runs inside main() and stdin is detached, so `curl ... | bash` cannot have a command swallow the rest of this script.
main() {
STAGE="before restart"
trap 'if [ "$STAGE" = "before restart" ]; then echo; echo "Update stopped (line $LINENO). The running app was NOT changed and keeps running the previous version."; else echo; echo "Update stopped after the restart step (line $LINENO)."; fi' ERR
DIR=${DIGITELL_DIR:-/opt/digitell-ops}; ENVF=${DIGITELL_ENV:-/opt/digitell-ops.env}; BK=${DIGITELL_BACKUPS:-/opt/digitell-ops-backups}
C="docker compose --env-file $ENVF -f compose.yml"
say() { printf '\n== %s\n' "$*"; }
cd "$DIR"
PREV=$(git rev-parse --short HEAD)
# Untracked files (e.g. someone's backup copy) are left alone. Edited tracked files:
#  - compose.yml: saved to the backups folder and replaced, because its settings now come from the env file
#  - Caddyfile:   KEPT exactly as it is on this server. Other services here may have added their own routes to it
#                 (it is the one HTTPS entry point on port 443); the repository's version is never put over it.
#  - any other edited file stops the update before anything is touched.
CHANGED=$(git status --porcelain --untracked-files=no | awk '{print $2}')
for f in $CHANGED; do
  case "$f" in deploy/server/compose.yml|deploy/server/Caddyfile) ;; *) echo "STOP: unexpected local changes:"; git status --short --untracked-files=no; exit 1 ;; esac
done
KEEP_CADDY=""
for f in $CHANGED; do
  mkdir -p "$BK"
  if [ "$f" = "deploy/server/compose.yml" ]; then
    cp deploy/server/compose.yml "$BK/compose.local-$(date +%F-%H%M).yml"
    echo "Local compose.yml differs from the repository. Saved a copy to $BK and using the repository version. Lines that differed:"
    git diff --unified=0 -- deploy/server/compose.yml | grep -E '^[+-][^+-]' | sed -E 's/(TOKEN|SECRET|PASSWORD|KEY)([^=:]*[=:]).*/\1\2 <hidden>/' | head -20 || true
    git checkout -- deploy/server/compose.yml
  else
    KEEP_CADDY="$BK/Caddyfile.local-$(date +%F-%H%M%S)"; cp -p deploy/server/Caddyfile "$KEEP_CADDY"
    echo "Local Caddyfile differs from the repository (routes were added on this server). It is kept as it is; a copy is in $KEEP_CADDY"
  fi
done

say "Backup before update"
mkdir -p "$BK"; F="$BK/pre-update-$(date +%F-%H%M).dump"
(cd deploy/server && $C exec -T db pg_dump -U digitell -Fc digitell > "$F" < /dev/null)
(cd deploy/server && $C exec -T db sh -c 'pg_restore -l > /dev/null' < "$F") && echo "backup ok: $F ($(du -h "$F" | cut -f1))" || { echo "STOP: backup is not readable"; exit 1; }

say "Code"
if [ -n "${1:-}" ]; then git fetch --depth 100 origin digitell-ops && git reset --hard "$1"; else git fetch --depth 1 origin digitell-ops && git reset --hard FETCH_HEAD; fi
git log --oneline -1
# put this server's own Caddyfile back (the web server keeps running on it throughout; it is never restarted here)
if [ -n "$KEEP_CADDY" ]; then cat "$KEEP_CADDY" > deploy/server/Caddyfile; echo "Caddyfile: this server's version kept."; fi

say "Build (the running app stays up while this builds)"
cd deploy/server && $C build app
say "Restart app only"
STAGE="restart"
$C up -d app
for _ in $(seq 1 60); do curl -fsS http://127.0.0.1:3010/healthz >/dev/null 2>&1 && break; sleep 2; done
curl -fsS http://127.0.0.1:3010/healthz >/dev/null && echo "app healthy" || { echo "App did not come back. Roll back with: bash $DIR/deploy/server/update.sh $PREV"; exit 1; }
echo
echo "Updated from $PREV to $(git -C "$DIR" rev-parse --short HEAD).  Roll back: bash $DIR/deploy/server/update.sh $PREV"
echo "Now run: bash $DIR/deploy/server/status.sh"
}
main "$@" < /dev/null
