#!/usr/bin/env bash
# Puts a version of DigiTell Docs live on the server.
#
#   deploy/release.sh <folder with the code> <name of the version>    for example: deploy/release.sh /opt/digitell-docs/code/6254d07 6254d07
#   deploy/release.sh --back                                          goes back to the version before
#
# It builds the version and runs its tests, saves the data, tries the version on a copy of that data, and only then switches.
# People wait a few seconds, and what they are writing meanwhile is kept in their browser and sent after.
# If the new version does not answer, the old one comes back by itself.
# Settings are read from /opt/digitell-docs/.env. Only containers, volumes and images named digitell-docs* are touched.
set -euo pipefail

NAME=digitell-docs
HOME_DIR=${DOCS_HOME:-/opt/digitell-docs}
NET=${DOCS_NET:-digitell_default}
DATA=$NAME-data
ENV_FILE=$HOME_DIR/.env
RUN=(node --disable-warning=ExperimentalWarning)
SAFE=(--read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges --cpus 2 --log-opt max-size=10m --log-opt max-file=3)

say() { echo "[$(date -u +%H:%M:%S)] $*"; }
has() { docker container inspect "$1" >/dev/null 2>&1; }
set_in_env() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
image_of() { docker inspect -f '{{.Config.Image}}' "$1"; }
note() { echo "$(date -u +%FT%TZ) $*" >> "$HOME_DIR/releases.log"; }
# Waits until a container says it is healthy, at most a minute.
healthy() {
  for _ in $(seq 60); do
    case "$(docker inspect -f '{{.State.Status}} {{.State.Health.Status}}' "$1" 2>/dev/null)" in
      "running healthy") return 0 ;;
      exited*|dead*|restarting*|"") return 1 ;;
    esac
    sleep 1
  done
  return 1
}
start_live() { docker run -d --name "$NAME" --restart unless-stopped --network "$NET" --env-file "$ENV_FILE" -v "$DATA:/app/data" --memory 1536m "${SAFE[@]}" "$1" >/dev/null; }
# The place to try things: example data only, in memory, fresh every twelve hours. It needs a code in the link, so without DEMO_CODE there is none.
start_demo() {
  local code; code=$(set_in_env DEMO_CODE)
  docker rm -f "$NAME-demo" >/dev/null 2>&1 || true
  [ -n "$code" ] || return 0
  docker run -d --name "$NAME-demo" --restart unless-stopped --network "$NET" -e DEMO=1 -e DEMO_HOURS=12 -e DEMO_CODE="$code" -e PUBLIC_URL="$(set_in_env DEMO_URL)" -e TZ_NAME="$(set_in_env TZ_NAME)" -e MAX_FILE_MB=20 -e MAX_IMPORT_MB=50 --tmpfs /app/data:uid=1000,gid=1000,size=400m --memory 768m "${SAFE[@]}" "$1" >/dev/null
}
drop_try() { docker rm -f "$NAME-try" >/dev/null 2>&1 || true; docker volume rm "$NAME-try" >/dev/null 2>&1 || true; }

[ -f "$ENV_FILE" ] || { echo "There is no $ENV_FILE yet. README.md lists what goes in it."; exit 1; }

if [ "${1:-}" = "--back" ]; then
  has "$NAME-old" || { echo "There is no older version to go back to."; exit 1; }
  say "Going back to $(image_of "$NAME-old")"
  docker stop "$NAME" >/dev/null; docker rename "$NAME" "$NAME-new"; docker rename "$NAME-old" "$NAME"; docker start "$NAME" >/dev/null
  if healthy "$NAME"; then
    docker rename "$NAME-new" "$NAME-old"; docker update --restart=no "$NAME-old" >/dev/null; docker update --restart=unless-stopped "$NAME" >/dev/null
    start_demo "$(image_of "$NAME")"; note "back to $(image_of "$NAME")"; say "Done"; exit 0
  fi
  docker stop "$NAME" >/dev/null || true; docker rename "$NAME" "$NAME-old"; docker rename "$NAME-new" "$NAME"; docker start "$NAME" >/dev/null
  say "The older version did not answer, so nothing changed."; exit 1
fi

SRC=${1:?folder with the code}; V=${2:?name of the version}; IMAGE=$NAME:$V
[ -f "$SRC/Dockerfile" ] || { echo "$SRC has no Dockerfile."; exit 1; }

say "Building $IMAGE and running its tests"
docker build -q -t "$IMAGE" "$SRC" >/dev/null

if has "$NAME" && [ "$(docker inspect -f '{{.State.Status}}' "$NAME")" = running ]; then
  COPY=before-$V-$(date -u +%Y%m%d%H%M%S).db
  say "Saving the data: $COPY"
  docker exec "$NAME" "${RUN[@]}" deploy/snapshot.ts "/app/data/backups/$COPY"
  say "Trying the new version on that copy"
  drop_try
  docker run -d --name "$NAME-try" --network none -v "$DATA:/from:ro" -v "$NAME-try:/app/data" --memory 1536m "${SAFE[@]}" "$IMAGE" sh -c "cp /from/backups/$COPY /app/data/docs.db && exec ${RUN[*]} server/index.ts" >/dev/null
  if ! healthy "$NAME-try"; then docker logs --tail 30 "$NAME-try"; drop_try; note "refused $V"; say "It does not start on our data. The live version was not touched."; exit 1; fi
  drop_try
fi

say "Switching"
# The version before stays aside until the new one answers, so a failed try does not take away the way back.
docker rm -f "$NAME-older" >/dev/null 2>&1 || true
if has "$NAME-old"; then docker rename "$NAME-old" "$NAME-older"; fi
if has "$NAME"; then docker stop "$NAME" >/dev/null; docker rename "$NAME" "$NAME-old"; docker update --restart=no "$NAME-old" >/dev/null; fi
start_live "$IMAGE" || true
if ! healthy "$NAME"; then
  docker logs --tail 30 "$NAME" || true; docker rm -f "$NAME" >/dev/null 2>&1 || true
  if has "$NAME-old"; then docker rename "$NAME-old" "$NAME"; docker update --restart=unless-stopped "$NAME" >/dev/null; docker start "$NAME" >/dev/null; healthy "$NAME" && say "The new version did not answer. The old one is live again."; fi
  if has "$NAME-older"; then docker rename "$NAME-older" "$NAME-old"; fi
  note "failed $V"; exit 1
fi
docker rm -f "$NAME-older" >/dev/null 2>&1 || true
start_demo "$IMAGE"
note "live $V"
# The last five versions stay ready to use. Docker itself refuses to remove one that a container still needs.
docker images --format '{{.Repository}}:{{.Tag}}' "$NAME" | tail -n +6 | xargs -r docker rmi >/dev/null 2>&1 || true
say "Version $V is live"
