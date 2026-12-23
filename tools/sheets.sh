#!/usr/bin/env bash
# tools/sheets.sh: contact sheets of screens/ for looking through all stills (shots/z-*.png)
cd "$(dirname "$0")/../screens" || exit 1
for i in a b c; do for w in 390 1440 1920; do
  for t in light dark; do ( list=(); for v in home course explainer exercise quiz; do list+=("$i-$v-$w-$t.png"); done
    if [ "$w" = 390 ]; then python3 ../tools/sheet.py "../shots/z-$i-$w-$t.png" 844 "${list[@]}"; else python3 ../tools/sheet.py "../shots/z-$i-$w-$t.png" 480 "${list[@]}"; fi ) & done
done; done; wait
