#!/usr/bin/env bash
# tools/set.sh a light 1440 900: all five screens at one size
cd "$(dirname "$0")/.."
for v in home course explainer exercise quiz; do tools/try.sh $1 $v $2 $3 $4 "" 900 "?bare=1" & done; wait
