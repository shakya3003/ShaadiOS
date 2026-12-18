#!/usr/bin/env bash
# Build, run the fixture in the target image, then publish to the private repository.
set -euo pipefail
image=${1:?Expected a tagged ShaadiOS ECR image}
registry=${image%%/*}
if docker buildx version >/dev/null 2>&1; then
    docker buildx build --platform linux/amd64 --provenance=false --load \
        -f infra/Dockerfile -t "$image" .
else
    DOCKER_BUILDKIT=0 docker build --platform linux/amd64 -f infra/Dockerfile -t "$image" .
fi
docker run --rm --platform linux/amd64 --entrypoint python \
    -v "$PWD/infra/smoke.py:/var/task/infra/smoke.py:ro" \
    -v "$PWD/fixtures/eight-guests.json:/var/task/fixtures/eight-guests.json:ro" \
    "$image" -m infra.smoke --handler
auth=$(mktemp -d)
client=(docker --config "$auth")
# A fresh credential directory hides the selected Docker context. Keep the
# socket that built the image, including on rootless Linux and Docker Desktop.
if [[ -z ${DOCKER_HOST:-} ]] && socket=$(docker context inspect --format '{{.Endpoints.docker.Host}}' 2>/dev/null) \
        && [[ "$socket" == unix://* ]]; then
    client+=(--host "$socket")
fi
trap 'docker --config "$auth" logout "$registry" >/dev/null' EXIT
aws ecr get-login-password | docker --config "$auth" login --username AWS --password-stdin "$registry"
"${client[@]}" push "$image"
