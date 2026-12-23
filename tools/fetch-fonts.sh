#!/usr/bin/env bash
# Downloads the official font releases into fonts/raw (not committed).
set -u
cd "$(dirname "$0")/../fonts/raw"
get(){ timeout 100 curl -fsSL -o "$2" "$1" || echo "FAILED $1"; }
get https://github.com/githubnext/monaspace/releases/download/v1.400/monaspace-variable-v1.400.zip monaspace.zip &
get https://github.com/github/mona-sans/releases/download/v2.0.27/mona-sans-variable-v2.0.27.zip monasans.zip &
get https://github.com/JetBrains/JetBrainsMono/releases/download/v2.304/JetBrainsMono-2.304.zip jbm.zip &
get https://github.com/eigilnikolajsen/commit-mono/releases/download/v1.143/CommitMono-1.143.zip commit.zip &
get 'https://raw.githubusercontent.com/rosettatype/handjet/HEAD/fonts/Handjet%5BELGR,ELSH,wght%5D.ttf' Handjet.ttf &
get https://raw.githubusercontent.com/rosettatype/handjet/HEAD/OFL.txt Handjet-OFL.txt &
get 'https://raw.githubusercontent.com/Instrument/instrument-sans/HEAD/fonts/variable/InstrumentSans%5Bwdth,wght%5D.ttf' InstrumentSans.ttf &
get https://raw.githubusercontent.com/Instrument/instrument-sans/HEAD/OFL.txt InstrumentSans-OFL.txt &
get https://raw.githubusercontent.com/githubnext/monaspace/v1.400/LICENSE Monaspace-OFL.txt &
get https://raw.githubusercontent.com/github/mona-sans/v2.0.27/OFL.txt MonaSans-OFL.txt &
wait
for z in monaspace monasans jbm commit; do mkdir -p $z; unzip -qo $z.zip -d $z; done
