#!/bin/sh
# Builds the image, starts it as compose.yaml does, publishes a page to it, and looks at it.
set -eu
name="vdp-try-$$"
desk=$(mktemp -d)
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$desk"' EXIT
docker build -q -t flawtrail-vdp:try .
# The desk needs the packages. They are in the stage that builds, and not in the image.
docker build -q --target build -t flawtrail-vdp:desk .
run() { docker run --rm --network "$1" -v "$desk:/desk" -v "$PWD/examples:/app/examples:ro" --user "$(id -u):$(id -g)" flawtrail-vdp:desk node src/desk/main.ts "$2" "$3" ${4+"$4"} --desk /desk/keys; }
run none setup http://localhost:18470 "Example" >"$desk/said"
owner=$(sed -n 's/^ *OWNER=//p' "$desk/said")
docker run -d --name "$name" --read-only --cap-drop ALL --security-opt no-new-privileges:true --memory 512m -p 18470:18470 -e PORT=18470 -e ADDRESS=http://localhost:18470 -e OWNER="$owner" flawtrail-vdp:try >/dev/null
for _ in $(seq 30); do curl -sf http://localhost:18470/health >/dev/null && break; sleep 0.5; done
run "container:$name" publish /desk/keys/page
curl -sf http://localhost:18470/en | grep -q "Example"
curl -sf http://localhost:18470/.well-known/security.txt | grep -q "^Contact: http://localhost:18470/report"
test "$(docker exec "$name" id -u)" = 1000
echo "The image works."
