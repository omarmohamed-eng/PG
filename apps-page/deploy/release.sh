#!/usr/bin/env bash
# Puts a version of the apps page live, or goes back to the one before.
#   deploy/release.sh <version>      run from the apps-page folder of that commit
#   deploy/release.sh --back
# Settings come from /opt/digitell-apps/.env. Only containers named digitell-apps* are touched.
set -euo pipefail
N=digitell-apps
run() { docker run -d --name $N --restart unless-stopped --network "${APPS_NET:-digitell_default}" --env-file "${APPS_ENV:-/opt/digitell-apps/.env}" -v $N-data:/app/data --memory 256m --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges --log-opt max-size=10m --log-opt max-file=3 "$1" >/dev/null; }
healthy() { for _ in $(seq 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' $N 2>/dev/null)" = healthy ] && return 0; sleep 1; done; return 1; }
now() { docker inspect -f '{{.Config.Image}}' "$1" 2>/dev/null || true; }
if [ "${1:?version, or --back}" = --back ]; then NEW=$(now $N-old); [ -n "$NEW" ] || { echo "There is no older version."; exit 1; }
else NEW=$N:$1; docker build -t "$NEW" "$(dirname "$0")/.."; fi
OLD=$(now $N)
docker rm -f $N-old >/dev/null 2>&1 || true
[ -z "$OLD" ] || { docker stop $N >/dev/null; docker rename $N $N-old; docker update --restart=no $N-old >/dev/null; }
if run "$NEW" && healthy; then echo "Live: $NEW (before: ${OLD:-nothing})"; exit 0; fi
docker logs --tail 30 $N || true
docker rm -f $N >/dev/null 2>&1 || true
[ -z "$OLD" ] || { docker rename $N-old $N; docker update --restart=unless-stopped $N >/dev/null; docker start $N >/dev/null; }
echo "$NEW did not answer. ${OLD:-Nothing} is live."; exit 1
