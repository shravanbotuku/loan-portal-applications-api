#!/usr/bin/env bash
# The checks shared by pull requests and main: unit tests, then build both images
# (amd64 and arm64) and scan each one with Trivy. Needs docker with buildx.
# It never logs in to AWS and never pushes. Run it with: bash scripts/check.sh
set -euo pipefail

# Trivy runs from a container pinned by digest, so no extra GitHub Action is needed.
# Dependabot does not see this line: update the version and digest by hand.
TRIVY_IMAGE="ghcr.io/aquasecurity/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36"
BUILDER="ci-builder"
IMAGE="loan-portal-applications-api"

cd "$(dirname "$0")/.."

# 1. Unit tests, inside the same Node image the Dockerfile uses (the runner has no Node 26).
# Taking the name from the Dockerfile keeps one pin, which Dependabot keeps current.
# This Dockerfile uses a distroless image: its entrypoint is already "node", so only the arguments follow.
node_image=$(grep -m1 -o 'gcr.io/distroless/nodejs[^ ]*@sha256:[0-9a-f]*' Dockerfile)
echo "Unit tests with ${node_image%%@*}"
docker run --rm -v "$PWD:/app:ro" -w /app "$node_image" --test test/

# 2. A builder that can make multi-platform images and keeps its layer cache,
# so the push build later in the workflow reuses what is built here.
docker buildx inspect "$BUILDER" > /dev/null 2>&1 || docker buildx create --name "$BUILDER" --driver docker-container > /dev/null

# 3. Build each platform into the local docker, save it as a file and scan it.
# The scan fails the script on any HIGH or CRITICAL finding that has a fix available.
# --ignore-unfixed skips findings with no fixed version yet (nothing here can fix those); they stay visible in a plain Trivy run.
mkdir -p scan
for arch in amd64 arm64; do
  echo "Build and scan linux/$arch"
  docker buildx build --builder "$BUILDER" --platform "linux/$arch" \
    --provenance=false --sbom=false --load -t "$IMAGE:scan-$arch" .
  docker save -o "scan/$arch.tar" "$IMAGE:scan-$arch"
  docker run --rm -v "$PWD/scan:/scan:ro" "$TRIVY_IMAGE" image \
    --input "/scan/$arch.tar" --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --no-progress
done
