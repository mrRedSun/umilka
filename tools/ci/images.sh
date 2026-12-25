#!/usr/bin/env bash
# The images as a release publishes them, into images/, and the scan of them. For the job `images` of ci.yml.
#
#   images.sh build   with the stages of .kept/compiler, when that is there, and otherwise everything anew. Meanwhile
#                     it fetches the scanner's newest database, and rehearses the push with images made up for it
#   images.sh check   scans the images with that database, and rehearses the push of them
set -euo pipefail

case "${1:-}" in
  build)
    node tools/release/scan.ts --fetch .kept/scan &
    fetched=$!
    pnpm check:release publish > .kept/rehearsal.txt 2>&1 &
    rehearsal=$!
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
    builder="release-$$"
    docker buildx create --name "$builder" --driver docker-container --driver-opt "image=${BUILDKIT:?}"
    trap 'docker buildx rm "$builder"' EXIT
    docker buildx bake --builder "$builder" --progress plain "${options[@]}" release
    ls -l images
    rehearsed=0
    wait "$rehearsal" || rehearsed=$?
    cat .kept/rehearsal.txt
    wait "$fetched"
    ((rehearsed == 0))
    ;;
  check)
    node tools/release/scan.ts --database .kept/scan images/app.tar images/compiler.tar > .kept/scan.txt 2>&1 &
    scan=$!
    rehearsed=0 scanned=0
    RELEASE_IMAGES="$PWD/images" pnpm check:release finished || rehearsed=$?
    wait "$scan" || scanned=$?
    cat .kept/scan.txt
    echo "the rehearsal ended with $rehearsed, the scan with $scanned"
    ((rehearsed == 0 && scanned == 0))
    ;;
  *)
    echo "usage: images.sh build | check" >&2
    exit 2
    ;;
esac
