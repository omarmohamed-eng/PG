#!/usr/bin/env bash
# Puts a version of Sprint live on the server.
#
#   deploy/release.sh <folder with the code> <name of the version>    for example: deploy/release.sh /opt/digitell-sprint/code/6254d07 6254d07
#   deploy/release.sh --back                                          goes back to the version before
#
# It builds the version and runs its tests, tries it on a copy of the data, saves the data, and only then switches.
# People wait about three seconds. If the new version does not answer, the old one comes back by itself.
# Settings are read from /opt/digitell-sprint/.env. Only containers named digitell-sprint* are touched.
set -euo pipefail

NAME=digitell-sprint
HOME_DIR=${SPRINT_HOME:-/opt/digitell-sprint}
NET=${SPRINT_NET:-digitell_default}
DATA=$NAME-data
ENV_FILE=$HOME_DIR/.env
SAFE=(--read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges --log-opt max-size=10m --log-opt max-file=3)

say() { echo "[$(date -u +%H:%M:%S)] $*"; }
has() { docker container inspect "$1" >/dev/null 2>&1; }
# Waits until a container says it is healthy, at most 40 seconds.
healthy() {
  for _ in $(seq 40); do
    case "$(docker inspect -f '{{.State.Status}} {{.State.Health.Status}}' "$1" 2>/dev/null)" in
      "running healthy") return 0 ;;
      exited*|dead*|"") return 1 ;;
    esac
    sleep 1
  done
  return 1
}
note() { echo "$(date -u +%FT%TZ) $*" >> "$HOME_DIR/releases.log"; }
start_live() { docker run -d --name "$NAME" --restart unless-stopped --network "$NET" --env-file "$ENV_FILE" -v "$DATA:/app/data" --memory 768m "${SAFE[@]}" "$1" >/dev/null; }
# The place to try things: example data only, no sign-in, nothing is kept, fresh every twelve hours.
start_demo() {
  docker rm -f "$NAME-demo" >/dev/null 2>&1 || true
  docker run -d --name "$NAME-demo" --restart unless-stopped --network "$NET" -e DEMO=1 -e DEMO_HOURS=12 -e TZ_NAME=Africa/Cairo --tmpfs /app/data:uid=1000,gid=1000,size=200m --memory 512m "${SAFE[@]}" "$1" >/dev/null
}

[ -f "$ENV_FILE" ] || { echo "There is no $ENV_FILE yet. README.md lists what goes in it."; exit 1; }

if [ "${1:-}" = "--back" ]; then
  has "$NAME-old" || { echo "There is no older version to go back to."; exit 1; }
  say "Going back to $(docker inspect -f '{{.Config.Image}}' "$NAME-old")"
  docker stop "$NAME" >/dev/null; docker rename "$NAME" "$NAME-new"; docker rename "$NAME-old" "$NAME"; docker start "$NAME" >/dev/null
  if healthy "$NAME"; then docker rename "$NAME-new" "$NAME-old"; start_demo "$(docker inspect -f '{{.Config.Image}}' "$NAME")"; note "back to $(docker inspect -f '{{.Config.Image}}' "$NAME")"; say "Done"; exit 0; fi
  docker stop "$NAME" >/dev/null || true; docker rename "$NAME" "$NAME-old"; docker rename "$NAME-new" "$NAME"; docker start "$NAME" >/dev/null; say "The older version did not answer, so nothing changed."; exit 1
fi

SRC=${1:?folder with the code}; V=${2:?name of the version}; IMAGE=$NAME:$V
[ -f "$SRC/Dockerfile" ] || { echo "$SRC has no Dockerfile."; exit 1; }

say "Building $IMAGE and running its tests"
docker build -q -t "$IMAGE" "$SRC" >/dev/null

if has "$NAME" && [ "$(docker inspect -f '{{.State.Status}}' "$NAME")" = running ]; then
  COPY=before-$V-$(date -u +%Y%m%d%H%M%S).db
  say "Saving the data: $COPY"
  docker exec "$NAME" node --disable-warning=ExperimentalWarning deploy/snapshot.js "/app/data/backups/$COPY"
  say "Trying the new version on that copy"
  docker rm -f "$NAME-try" >/dev/null 2>&1 || true
  docker run -d --name "$NAME-try" --network none -v "$DATA:/from:ro" --tmpfs /app/data:uid=1000,gid=1000,size=1g --memory 768m "${SAFE[@]}" "$IMAGE" sh -c "cp /from/backups/$COPY /app/data/sprint.db && exec node --disable-warning=ExperimentalWarning server/index.js" >/dev/null
  if ! healthy "$NAME-try"; then docker logs --tail 30 "$NAME-try"; docker rm -f "$NAME-try" >/dev/null; say "It does not start on our data. The live version was not touched."; exit 1; fi
  docker rm -f "$NAME-try" >/dev/null
fi

say "Switching"
docker rm -f "$NAME-old" >/dev/null 2>&1 || true
if has "$NAME"; then docker stop "$NAME" >/dev/null; docker rename "$NAME" "$NAME-old"; docker update --restart=no "$NAME-old" >/dev/null; fi
start_live "$IMAGE"
if ! healthy "$NAME"; then
  docker logs --tail 30 "$NAME"; docker rm -f "$NAME" >/dev/null
  if has "$NAME-old"; then docker rename "$NAME-old" "$NAME"; docker update --restart=unless-stopped "$NAME" >/dev/null; docker start "$NAME" >/dev/null; healthy "$NAME" && say "The new version did not answer. The old one is live again."; fi
  note "failed $V"; exit 1
fi
start_demo "$IMAGE"
note "live $V"
# The last five versions stay ready to use. Docker itself refuses to remove one that a container still needs.
docker images --format '{{.Repository}}:{{.Tag}}' "$NAME" | tail -n +6 | xargs -r docker rmi >/dev/null 2>&1 || true
say "Version $V is live"
