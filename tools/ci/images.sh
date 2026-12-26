#!/usr/bin/env bash
# The images as a release publishes them, into images/, their scan, and the rehearsal of their push. For the job
# `images` of ci.yml, on a machine that is thrown away afterwards: the builder stays on it.
#
# With the stages of .kept/compiler, when that is there, and otherwise everything anew. What needs no finished image
# runs beside the build: the scanner fetches its newest database, and small images made up for it are pushed.
set -euo pipefail

mkdir -p .kept
# 4 GB, in memory: the machine has 16, and its disk is slow and busy with the build.
scanner=/dev/shm/scanner
node tools/release/scan.ts --fetch "$scanner" > .kept/database.txt 2>&1 &
database=$!
pnpm check:release publish > .kept/small.txt 2>&1 &
small=$!

options=()
if [[ -f .kept/compiler/compiler.tar ]]; then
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
finish "the scanner's database" "$database" .kept/database.txt
node tools/release/scan.ts --database "$scanner" images/app.tar images/compiler.tar > .kept/scan.txt 2>&1 &
scan=$!
RELEASE_IMAGES="$PWD/images" pnpm check:release finished || failed+=("the push of the finished images")
finish "the scan" "$scan" .kept/scan.txt
finish "the push of small images" "$small" .kept/small.txt
if ((${#failed[@]} > 0)); then
  printf '::error::failed: %s\n' "${failed[@]}"
  exit 1
fi
