#!/usr/bin/env bash
# The images as a release publishes them, into images/, their scan, and the rehearsal of their push. For the job
# `images` of ci.yml, on a machine that is thrown away afterwards.
#
# There are two ways. With the stages of .kept/compiler, what needs no finished image runs beside the build: the
# scanner fetches its newest database, and small images made up for the rehearsal are pushed. Without them, which is
# how the weekly run builds, everything is built anew, and one step follows the other: the layers of the
# whole build and the scanner's database, 4 GB, may not both have room. So the builder goes before the scan.
#
# With RELEASE_BUILD_ONLY=true it builds everything anew and stops there: release.yml does the rest with the files.
set -euo pipefail

if [[ "${RELEASE_BUILD_ONLY:-false}" == true ]]; then
  docker buildx create --name release --driver docker-container --driver-opt "image=${BUILDKIT:?}"
  docker buildx bake --builder release --progress plain release
  ls -l images
  exit 0
fi

mkdir -p .kept
is_kept=false
if [[ -f .kept/compiler/compiler.tar ]]; then is_kept=true; fi

pnpm check:release publish > .kept/small.txt 2>&1 &
small=$!

options=()
if $is_kept; then
  # In memory: the machine has 16 GB, and its disk is slow and busy with the build.
  scanner=/dev/shm/scanner
  node tools/release/scan.ts --fetch "$scanner" > .kept/database.txt 2>&1 &
  database=$!
  # What `docker save` writes is an OCI layout, which any builder can read.
  layout="$PWD/.kept/layout"
  mkdir -p "$layout"
  tar -xf .kept/compiler/compiler.tar -C "$layout"
  sandbox="oci-layout://$layout:sandbox" notices="oci-layout://$layout:notices"
  options=(
    "--allow=fs.read=$layout"
    --set "release-compiler.contexts.sandbox=$sandbox" --set "release-compiler.contexts.notices=$notices"
    --set "release-app.contexts.compiler-notices=$notices" --set "app.contexts.compiler-notices=$notices"
  )
fi
docker buildx create --name release --driver docker-container --driver-opt "image=${BUILDKIT:?}"
docker buildx bake --builder release --progress plain "${options[@]}" release
ls -l images

failed=()
# finish <what> <process> <file with what it said>
finish() {
  wait "$2" || failed+=("$1")
  echo "::group::$1"
  cat "$3"
  echo "::endgroup::"
}
rehearse() {
  RELEASE_IMAGES="$PWD/images" pnpm check:release finished || failed+=("the push of the finished images")
}
if $is_kept; then
  finish "the scanner's database" "$database" .kept/database.txt
  node tools/release/scan.ts --database "$scanner" images/app.tar images/compiler.tar > .kept/scan.txt 2>&1 &
  scan=$!
  rehearse
  finish "the scan" "$scan" .kept/scan.txt
else
  docker buildx rm release
  df -h .
  node tools/release/scan.ts images/app.tar images/compiler.tar || failed+=("the scan")
  df -h .
  rehearse
fi
finish "the push of small images" "$small" .kept/small.txt
if ((${#failed[@]} > 0)); then
  printf '::error::failed: %s\n' "${failed[@]}"
  exit 1
fi
