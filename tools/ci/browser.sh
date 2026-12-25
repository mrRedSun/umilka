#!/usr/bin/env bash
# Puts one of Playwright's browsers on a CI machine, with the system packages it needs, in a few seconds.
#
#   browser.sh key <engine>              the name in GitHub's cache
#   browser.sh put <engine> <directory>  from the directory, when the cache had filled it. Otherwise installs the
#                                        browser as Playwright does, and fills the directory for the cache
#
# apt takes most of the 20 to 45 seconds of an installation. What it changes on the machine is kept as an archive of
# files, for the very version of GitHub's image that it was made on: another version has another name in the cache.
set -euo pipefail

usage() {
  echo "usage: browser.sh key <engine> | put <engine> <directory>" >&2
  exit 2
}
command="${1:-}" engine="${2:-}"
case "$engine" in chromium | firefox | webkit) ;; *) usage ;; esac

browsers="$HOME/.cache/ms-playwright"

case "$command" in
  key)
    version="$(node -p 'require("./package.json").devDependencies.playwright')"
    # This file says what is in the archive.
    script="$(sha256sum "${BASH_SOURCE[0]}" | cut -c1-12)"
    echo "browser-$engine-$version-${ImageOS:?}-${ImageVersion:?}-$script"
    ;;
  put)
    directory="${3:?}"
    if [[ -f "$directory/system.tar" && -f "$directory/browser.tar" ]]; then
      mkdir -p "$browsers"
      tar -xf "$directory/browser.tar" -C "$browsers"
      sudo tar -xf "$directory/system.tar" -C /
      echo "$engine is from the cache"
      exit 0
    fi
    marker="$(mktemp)"
    # A file's change time says when it came to this machine; its own time is that of the package.
    sleep 1
    pnpm exec playwright install --with-deps "$engine"
    mkdir -p "$directory"
    # Also what the packages' own scripts made: the lists of libraries, of fonts and of GIO's modules.
    # Without apt's and dpkg's own files: nothing is installed on this machine after this.
    sudo find /etc /usr /var/cache/fontconfig -xdev -cnewer "$marker" \
      \( -path /usr/share/doc -o -path /usr/share/man \) -prune -o \
      -cnewer "$marker" \( -type f -o -type l \) -print0 |
      sudo tar --null --no-recursion --files-from=- -cf "$directory/system.tar"
    sudo chown "$(id -u):$(id -g)" "$directory/system.tar"
    tar -cf "$directory/browser.tar" -C "$browsers" .
    rm "$marker"
    ls -l "$directory"
    ;;
  *) usage ;;
esac
