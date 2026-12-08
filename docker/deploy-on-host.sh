#!/usr/bin/env bash
# Runs a deploy on the host (decision 0091): pulls the images of one commit, migrates the database,
# starts the stack and removes old images. It reads the GHCR token from stdin and logs in with a
# Docker config of its own, deleted on exit, so the token never stays on the host and the host's own
# registry logins are left alone. That config links the host's CLI plugins and contexts, so Compose
# and the current context work as they do for the host's user.
#
# Usage: deploy-on-host.sh <app dir> <registry user> <image tag> < token
set -euo pipefail

app_dir="$1"
registry_user="$2"
image_tag="$3"
host_config="${DOCKER_CONFIG:-$HOME/.docker}"
kept_commits=2

DOCKER_CONTEXT="$(docker context show)"
DOCKER_CONFIG="$(mktemp -d)"
export DOCKER_CONTEXT DOCKER_CONFIG
trap 'rm -rf "$DOCKER_CONFIG"' EXIT

for shared in cli-plugins contexts; do
  if [ -d "$host_config/$shared" ]; then
    ln -s "$host_config/$shared" "$DOCKER_CONFIG/$shared"
  fi
done

docker login ghcr.io -u "$registry_user" --password-stdin

cd "$app_dir"
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml run --rm --no-deps -T api node dist/migrate.js < /dev/null
docker compose -f docker-compose.prod.yml up -d --remove-orphans
docker compose -f docker-compose.prod.yml ps

# The newest bundle is the one that the containers now use.
ls -t prod-*.rhsb | tail -n +2 | xargs -r rm -f --

for image in app platform backoffice; do
  docker images "ghcr.io/aodihis/leren-$image" --format '{{.Repository}}:{{.Tag}}' |
    grep -v -e ':latest$' -e ":${image_tag}\$" |
    tail -n +"$kept_commits" |
    xargs -r docker rmi || true
done

docker image prune -f
