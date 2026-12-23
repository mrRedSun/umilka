#!/usr/bin/env bash
# tools/try.sh a exercise light 1440 900 ["js"] [wait]: one screenshot into shots/
cd "$(dirname "$0")/.."
timeout 60 node tools/shot.mjs "file://$PWD/$1/index.html#$2${8:-}" "shots/$1-$2-$3-$4${9:-}.png" "$4" "$5" 1 "$3" "${6:-}" "${7:-600}"
