#!/usr/bin/env bash
# Gives DigiTell Ops a stable HTTPS address on port 443 of this server, without touching port 80,
# OpenClaw, or any DNS of the company domain.
#   bash /opt/digitell-ops/deploy/server/enable-https.sh            -> https://<server-ip-with-dashes>.sslip.io
#   bash /opt/digitell-ops/deploy/server/enable-https.sh my.host    -> a hostname that already points to this server
# If the certificate cannot be obtained, everything is put back and the current address keeps working.
set -Eeuo pipefail
main() {
DIR=${DIGITELL_DIR:-/opt/digitell-ops}; ENVF=${DIGITELL_ENV:-/opt/digitell-ops.env}
cd "$DIR/deploy/server"
C="docker compose --env-file $ENVF -f compose.yml"
set_kv() { grep -v "^$1=" "$ENVF" > "$ENVF.tmp" || true; echo "$1=$2" >> "$ENVF.tmp"; mv "$ENVF.tmp" "$ENVF"; chmod 600 "$ENVF"; }
say() { printf '\n== %s\n' "$*"; }

IP=$(curl -fsS -4 -m 10 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
HOST="${1:-$(echo "$IP" | tr . -).sslip.io}"
say "Address: https://$HOST  (this server: $IP)"
RES=$(getent ahostsv4 "$HOST" | awk '{print $1; exit}' || true)
[ "$RES" = "$IP" ] || { echo "STOP: $HOST resolves to '${RES:-nothing}', not to this server ($IP). Nothing was changed."; exit 1; }
if ss -ltn 2>/dev/null | grep -q ':443 ' && ! $C ps --format '{{.Service}}' 2>/dev/null | grep -qx caddy; then
  echo "STOP: port 443 is already used by another program. Nothing was changed."; exit 1
fi

PREV_URL=$(grep '^PUBLIC_URL=' "$ENVF" | cut -d= -f2-)
set_kv DOMAIN "$HOST"
say "Starting the HTTPS front (port 443 only) and requesting a certificate"
$C --profile caddy up -d caddy
OK=0
for _ in $(seq 1 60); do
  if curl -fsS -m 8 --resolve "$HOST:443:127.0.0.1" "https://$HOST/healthz" >/dev/null 2>&1; then OK=1; break; fi
  sleep 3
done
if [ "$OK" != 1 ]; then
  echo; echo "No valid certificate after 3 minutes. Most likely port 443 is closed in the Hostinger firewall, or the free"
  echo "certificate service refused this hostname. Last messages:"
  $C logs --tail 40 caddy 2>&1 | grep -iE 'error|challenge|obtain|rate' | tail -6 | cut -c1-220 || true
  $C --profile caddy stop caddy >/dev/null 2>&1 || true
  echo; echo "Put back: the HTTPS front is stopped and the app still uses $PREV_URL. Nothing else was changed."
  exit 1
fi

say "Certificate is valid. Switching the app's public address"
set_kv PUBLIC_URL "https://$HOST"
$C up -d app
for _ in $(seq 1 60); do curl -fsS "https://$HOST/healthz" --resolve "$HOST:443:127.0.0.1" >/dev/null 2>&1 && break; sleep 2; done
echo
echo "=============================================================="
echo " Stable address:  https://$HOST"
echo " The temporary address keeps working too: $PREV_URL"
echo " To go back:  sed -i 's#^PUBLIC_URL=.*#PUBLIC_URL=$PREV_URL#' $ENVF && cd $DIR/deploy/server && $C up -d app && $C --profile caddy stop caddy"
echo "=============================================================="
}
main "$@" < /dev/null
