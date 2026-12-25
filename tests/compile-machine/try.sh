#!/usr/bin/env bash
# Follows docs/DEPLOY.md, "The compiler in small VMs", and docs/COMPILE-MACHINE.md on fresh Ubuntu 24.04 machines in
# QEMU: install, a restart, a second machine, a new token, certificate and CA, a machine that is off, an upgrade,
# going back, one machine less, and the machine again from nothing. What DEPLOY.md says comes out of it word for word,
# with other addresses and directories.
#
#   sudo tests/compile-machine/try.sh <compiler image> <app image>
#
# Needs Docker, 12 GB in TMPDIR, qemu-system-x86, qemu-utils and cloud-image-utils. With
# /dev/kvm the machines are real VMs. Without it QEMU emulates them, and all of this takes over an hour. Then
# this host has to be quiet when the service starts: its self test must end within ten seconds.
#
# QEMU stands in for Proxmox. It starts the same image with the same settings for cloud-init, and
# `restrict=on` lets nothing out of the machines, names included, from the first boot on. This host is the
# app's host. What is not tried here: create-vm.sh, and the firewall's rules for what comes in.
set -euo pipefail

source_image="${1:?usage: try.sh <compiler image> <app image>}"
app_image="${2:?usage: try.sh <compiler image> <app image>}"
# shellcheck source=tests/compile-machine/machine.sh
. "$(dirname "$0")/machine.sh"
second=127.0.0.78
registry="$address:5055"
app="$work/umilka"
monitor=""
watcher=""

clean_up() {
  local result=$?
  [ -z "$watcher" ] || kill "$watcher" 2> /dev/null || true
  if [ "$result" != 0 ] && [ -e "$app/.env" ]; then in_app logs --no-log-prefix --tail 30 app || true; fi
  end_machines "$result"
  [ -z "$monitor" ] || kill "$monitor" 2> /dev/null || true
  systemctl stop compile-machine-try.timer compile-machine-try.service > /dev/null 2>&1 || true
  rm -f /run/systemd/system/compile-machine-try.* /var/lib/systemd/timers/stamp-compile-machine-try.timer
  systemctl daemon-reload
  [ ! -e "$app/.env" ] || in_app down --volumes --timeout 1 > /dev/null 2>&1 || true
  docker rm --force --volumes compile-machine-registry > /dev/null 2>&1 || true
  docker image rm "$registry/umilka-compiler:0.0.1" "$registry/umilka-compiler:0.0.2" > /dev/null 2>&1 || true
  rm -rf "$work"
  exit "$result"
}
trap clean_up EXIT

expect() {
  [ "$2" = "$3" ] || { echo "FAILED: $1: expected $2, got $3" >&2; exit 1; }
  echo "ok: $1"
}
refused() {
  local said
  if said="$("${@:3}" 2>&1)"; then echo "FAILED: $1: it went well" >&2; exit 1; fi
  [[ "$said" == *"$2"* ]] || { echo "FAILED: $1: it said $said" >&2; exit 1; }
  echo "ok: $1"
}
running_image() { machine_ssh -n docker inspect --format '{{.Config.Image}}' umilka-compiler-compiler-1 umilka-compiler-jail-1; }
served_until() { openssl s_client -connect "$address:8787" < /dev/null 2> /dev/null | openssl x509 -noout -enddate; }
in_app() { docker compose --project-directory "$app" "$@"; }
app_token() { docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' compile-machine-app-app-1 | sed -n 's/^COMPILER_TOKEN=//p'; }
# How many workers have been up since the app started, from its own log. It looks for them every 30 s at least.
app_has() {
  local up=0
  for _ in {1..45}; do
    up="$(in_app logs --no-log-prefix app | jq -r 'select(.message == "a compile worker is up") | .annotations.worker' | sort -u | wc -l)"
    [ "$up" != "$2" ] || break
    sleep 1
  done
  expect "$1" "$2" "$up"
}

# The commands of the guide, for this trial's directories and addresses. /opt/umilka-source is this checkout.
follow() {
  local block
  block="$(guide "$@" | sed "s|/opt/umilka-source|$repository|g; s|/opt/umilka-compiler|$control|g; s|/opt/umilka|$app|g
    s|192\.0\.2\.20|$address|g; s|192\.0\.2\.21|$second|g; /^editor /d")"
  printf '\n$ %s\n' "${block//$'\n'/$'\n'$ }"
  # shellcheck source=/dev/null
  . /dev/stdin <<< "$block"
}

part "The host: two versions in a registry"
prepare_host
docker run --detach --name compile-machine-registry --network host --env "REGISTRY_HTTP_ADDR=$registry" \
  registry@sha256:5632e29d4a6e320ed59c1a137df0eb5180f5902d27f737f7ff0e337b5c4efa04 > /dev/null
declare -A lines
for version in 0.0.1 0.0.2; do
  tag="$registry/umilka-compiler:$version"
  printf 'FROM %s\nLABEL try=%s\n' "$source_image" "$version" | docker build --quiet --network host --tag "$tag" - > /dev/null
  docker push --quiet "$tag" > /dev/null
  digest="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$tag" |
    sed -n "s|^$registry/umilka-compiler@||p")"
  lines[$version]="$tag@$digest"
  docker image rm "$tag" > /dev/null
done

part "The app's settings"
follow "4. The settings" 1
# Nobody signs in here, so no identity provider is needed. The machines are at addresses that only this host has.
cat > "$app/compose.override.yaml" <<'END'
services:
  app:
    network_mode: host
    ports: !reset []
    environment: { HOST: 0.0.0.0, PORT: 3977 }
END
(
  umask 077
  cat >> "$app/.env" <<END
COMPOSE_PROJECT_NAME=compile-machine-app
APP_IMAGE=$app_image
PUBLIC_ORIGIN=https://umilka.example.com
SECRET_KEY='$(openssl rand -base64 32)'
OIDC_ISSUER=https://id.example.com
OIDC_CLIENT_ID=umilka
OIDC_CLIENT_SECRET=unused
END
)

part "Install"
follow "The directory and the keys" 1
set_machines "$address"
set_image "${lines[0.0.1]}"
sed -i "s|^#APP_DIRECTORY=.*|APP_DIRECTORY=$app|" "$control/.env"
new_machine "$address"
machine_ssh -n 'grep PRETTY /etc/os-release; uname -r'
mv "$control/ssh/known_hosts" "$control/ssh/real"
refused "a machine whose key nobody confirmed is not trusted" "Host key verification failed" "$control/compile-machine.sh" ssh -n true
mv "$control/ssh/real" "$control/ssh/known_hosts"
follow "The first connection" 1
refused "check fails before there is a service" "no healthy answer" ./compile-machine.sh check
follow "Docker and the compiler" 1
expect "both containers run the first version" "$(printf '%s\n' "$registry/umilka-compiler:0.0.1"{,})" "$(running_image)"
machine_ssh -n 'docker version --format "Docker {{.Server.Version}}"; docker compose version; aa-status | grep umilka-jail'
expect "the CA's key is not on the machine" "" "$(machine_ssh -n 'find / -xdev -name ca.key')"
follow "6. Start the app" 2
app_has "the app uses the machine" 1
expect "the app's .env is still for its owner alone" 600 "$(stat -c %a "$app/.env")"

part "A restart"
before="$(machine_ssh -n cat /proc/sys/kernel/random/boot_id)"
machine_ssh -n systemctl reboot || true
healthy=000
for _ in {1..200}; do
  sleep 3
  now="$(machine_ssh -n cat /proc/sys/kernel/random/boot_id 2> /dev/null)" || continue
  [ "$now" != "$before" ] || continue
  healthy="$(health_with "$(< "$control/secrets/token")")" || true
  [ "$healthy" != 200 ] || break
done
expect "healthy after a restart, with no hand on it" 200 "$healthy"
"$control/compile-machine.sh" check
machine_ssh -n 'uptime; docker ps --format "{{.Names}} {{.Status}}"'

part "A second machine"
new_machine "$second"
follow "Add a second compile machine" 2
follow "Add a second compile machine" 3
app_has "the app uses both" 2
follow "Add a second compile machine" 4
cd "$control"
refused "ssh asks which of the two" "which machine?" ./compile-machine.sh ssh uptime
refused "an address that is not in the list is a mistake" "is not in MACHINES" ./compile-machine.sh update 192.0.2.99

part "A new token"
# All the time, does one of the machines take the token that the app runs with? That is what a learner needs.
old="$(< secrets/token)"
(
  while true; do
    token="$(app_token 2> /dev/null)"
    if [ -z "$token" ]; then echo "$SECONDS no app"; else
      echo "$SECONDS $(health_with "$token" "$address" || true) $(health_with "$token" "$second" || true)"
    fi
    sleep 0.5
  done
) > "$work/watched" &
watcher=$!
./compile-machine.sh token
kill "$watcher"; watcher=""
echo "Second, and what the first and the second machine say to the app's token:"
uniq "$work/watched"
expect "one machine took the app's token all the time" 0 "$(grep -v 'no app' "$work/watched" | grep -vc 200)"
for machine in "$address" "$second"; do
  expect "$machine refuses the old token" 401 "$(health_with "$old" "$machine")"
  expect "$machine takes the app's" 200 "$(health_with "$(app_token)" "$machine")"
done
app_has "the app uses both again" 2

part "A certificate that ends soon, and the nightly run"
(cd "$control" && DAYS=20 ./certificates.sh certificate ca "secrets/$address" "$address" &&
  tar --create --numeric-owner --transform "s|^secrets/$address|secrets|" "secrets/$address" |
    ./compile-machine.sh ssh "$address" 'cd /opt/umilka-compiler && tar --extract --numeric-owner &&
    docker compose up --detach --wait --force-recreate compiler')
refused "check says so" "its certificate ends within 30 days" "$control/compile-machine.sh" check
soon="$(served_until)"
# The units as they are, but for this trial's directory and its way to the machine.
for unit in service timer; do
  sed "s|/opt/umilka-compiler|$control|; s|^Type=oneshot|&\nEnvironment=\"PATH=$PATH\"|" \
    "$repository/deploy/compiler/umilka-compile-machine.$unit" > "/run/systemd/system/compile-machine-try.$unit"
done
(umask 077 && echo "url = \"http://$address:5056/all-is-well\"" > "$control/monitor.conf")
mkdir "$work/monitor" && touch "$work/monitor/all-is-well"
python3 -m http.server 5056 --bind "$address" --directory "$work/monitor" 2> "$work/monitor.log" > /dev/null &
monitor=$!
systemctl daemon-reload
systemctl start compile-machine-try.timer
systemctl list-timers --no-pager compile-machine-try.timer
systemctl start compile-machine-try.service || { journalctl -u compile-machine-try -n 40 --no-pager; exit 1; }
journalctl -u compile-machine-try --no-pager -o cat | tail -n 12
expect "the monitor was called" 1 "$(grep -c -m 1 all-is-well "$work/monitor.log")"
echo "was $soon, is $(served_until)"
[ "$soon" != "$(served_until)" ] || { echo "FAILED: the certificate is the old one" >&2; exit 1; }
expect "the app needed no change" 200 "$(health_with "$(app_token)")"

part "The nightly run while one machine is off"
stop_machine "$address"
if ./compile-machine.sh nightly > "$work/nightly.log" 2>&1; then echo "FAILED: the nightly run went well" >&2; exit 1; fi
tail -n 7 "$work/nightly.log"
expect "it checked the other one" 1 "$(grep -A 4 "== Checking $second" "$work/nightly.log" | grep -c "no way out")"
expect "and names the one that is off" "compile-machine.sh: not all went well with $address" "$(tail -n 1 "$work/nightly.log")"
new_machine "$address"
./compile-machine.sh update "$address"
./compile-machine.sh apply "$address"

part "A new CA, and with it new certificates"
rm -r ca secrets/*/cert.pem
./compile-machine.sh keys
./compile-machine.sh apply
./compile-machine.sh app
app_has "the app uses both with the new CA" 2

part "Upgrade"
set_image "${lines[0.0.2]}"
"$control/compile-machine.sh" apply
expect "both containers run the second version" "$(printf '%s\n' "$registry/umilka-compiler:0.0.2"{,})" "$(running_image)"

part "Going back"
set_image "${lines[0.0.1]}"
"$control/compile-machine.sh" apply
expect "both containers run the first version" "$(printf '%s\n' "$registry/umilka-compiler:0.0.1"{,})" "$(running_image)"

part "One machine less"
sed -i "/^MACHINES=/s/,$second//" .env
./compile-machine.sh app
rm -r "secrets/$second"
stop_machine "$second"
expect "the app knows one address" "COMPILER_URL=https://$address:8787" "$(grep ^COMPILER_URL= "$app/.env")"
app_has "the app uses the one that is left" 1

part "Everything went well"
