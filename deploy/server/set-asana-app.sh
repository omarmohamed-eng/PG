#!/usr/bin/env bash
# Stores the Asana app's Client ID and Client secret on the server so team members can connect their own Asana
# account. The two values are typed here (hidden) and written only to the server's env file: never put them in chat.
#   bash /opt/digitell-ops/deploy/server/set-asana-app.sh
set -euo pipefail
main() {
  local ENVF=/opt/digitell-ops.env DIR=/opt/digitell-ops/deploy/server
  [ -f "$ENVF" ] || { echo "STOP: $ENVF not found"; exit 1; }
  [ -r /dev/tty ] || { echo "STOP: run this in the server terminal (it has to ask you two questions)"; exit 1; }
  local id secret url
  url=$(grep '^PUBLIC_URL=' "$ENVF" | cut -d= -f2-)
  echo "In the Asana developer console the app's Redirect URL must be exactly:"
  echo "    ${url}/auth/asana/callback"
  echo
  printf 'Client ID (paste, then Enter): ' > /dev/tty; read -r id < /dev/tty
  printf 'Client secret (paste, it stays hidden, then Enter): ' > /dev/tty; read -r -s secret < /dev/tty; echo > /dev/tty
  id=$(printf '%s' "$id" | tr -d '[:space:]'); secret=$(printf '%s' "$secret" | tr -d '[:space:]')
  case "$id" in ''|*[!A-Za-z0-9_-]*) echo "STOP: that does not look like a Client ID. Nothing was changed."; exit 1;; esac
  [ "${#secret}" -ge 16 ] || { echo "STOP: that does not look like a Client secret. Nothing was changed."; exit 1; }
  cp -p "$ENVF" "$ENVF.bak"
  set_kv() { grep -v "^$1=" "$ENVF" > "$ENVF.tmp" || true; printf '%s=%s\n' "$1" "$2" >> "$ENVF.tmp"; mv "$ENVF.tmp" "$ENVF"; }
  set_kv ASANA_CLIENT_ID "$id"; set_kv ASANA_CLIENT_SECRET "$secret"
  chmod 600 "$ENVF"
  cd "$DIR"
  docker compose --env-file "$ENVF" -f compose.yml up -d app < /dev/null
  echo
  echo "Saved (the secret is not shown). The app restarted; it takes about a minute."
  echo "Next: Settings → Asana → switch on editing, then each person opens their page and presses \"Connect my Asana account\"."
  echo "To undo:  cp -p $ENVF.bak $ENVF && cd $DIR && docker compose --env-file $ENVF -f compose.yml up -d app"
}
main "$@" < /dev/null
