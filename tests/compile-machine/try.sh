#!/usr/bin/env bash
# Follows docs/COMPILE-MACHINE.md on a fresh Ubuntu 24.04 machine in QEMU, from the first line: install,
# a restart, a new token, certificate and CA, an upgrade, going back, and the machine again from nothing.
#
#   sudo tests/compile-machine/try.sh <compiler image>
#
# Needs Docker, 10 GB in TMPDIR, qemu-system-x86, qemu-utils and cloud-image-utils. With
# /dev/kvm the machine is a real VM. Without it QEMU emulates one, and all of this takes over an hour. Then
# this host has to be quiet when the service starts: its self test must end within ten seconds.
#
# QEMU stands in for Proxmox. It starts the same image with the same settings for cloud-init, and
# `restrict=on` lets nothing out of the machine, names included, from the first boot on. This host is the
# app's host. What is not tried here: create-vm.sh, and the firewall's rules for what comes in.
set -euo pipefail

source_image="${1:?usage: try.sh <compiler image>}"
# shellcheck source=tests/compile-machine/machine.sh
. "$(dirname "$0")/machine.sh"
registry="$address:5055"
app="$work/umilka"
monitor=""

clean_up() {
  local result=$?
  end_machine "$result"
  [ -z "$monitor" ] || kill "$monitor" 2> /dev/null || true
  systemctl stop compile-machine-try.timer compile-machine-try.service > /dev/null 2>&1 || true
  rm -f /run/systemd/system/compile-machine-try.* /var/lib/systemd/timers/stamp-compile-machine-try.timer
  systemctl daemon-reload
  [ ! -e "$app/compose.yaml" ] || docker compose --project-directory "$app" down --timeout 1 > /dev/null 2>&1 || true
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

part "The host: two versions in a registry, a stand-in for the app"
mkdir "$app"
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

part "Install"
new_control "${lines[0.0.1]}"
sed -i "s|^#APP_DIRECTORY=.*|APP_DIRECTORY=$app|" "$control/.env"
cp "$control/ca/ca.pem" "$app/compiler-ca.pem"
new_machine
machine_ssh -n 'grep PRETTY /etc/os-release; uname -r'
mv "$control/ssh/known_hosts" "$control/ssh/real"
refused "a machine whose key nobody confirmed is not trusted" "Host key verification failed" "$control/compile-machine.sh" ssh -n true
mv "$control/ssh/real" "$control/ssh/known_hosts"
refused "check fails before there is a service" "no healthy answer" "$control/compile-machine.sh" check
"$control/compile-machine.sh" update
"$control/compile-machine.sh" apply
expect "both containers run the first version" "$(printf '%s\n' "$registry/umilka-compiler:0.0.1"{,})" "$(running_image)"
machine_ssh -n 'docker version --format "Docker {{.Server.Version}}"; docker compose version; aa-status | grep umilka-jail'
expect "the CA's key is not on the machine" "" "$(machine_ssh -n 'find / -xdev -name ca.key')"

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

part "A new token"
# The app in small: healthy when the compile service takes the token and the certificate it has.
cat > "$app/compose.yaml" <<'END'
name: compile-machine-app
services:
  app:
    image: ${APP_IMAGE}
    network_mode: host
    user: "0:0"
    init: true
    volumes: ["./compiler-ca.pem:/run/ca.pem:ro"]
    environment: { COMPILER_URL: "${COMPILER_URL}", COMPILER_TOKEN: "${COMPILER_TOKEN}" }
    entrypoint: [/nodejs/bin/node, -e]
    command: ["setInterval(() => {}, 1e6)"]
    healthcheck:
      test:
        - CMD
        - /nodejs/bin/node
        - -e
        - |
          const { COMPILER_URL, COMPILER_TOKEN } = process.env
          const options = { ca: fs.readFileSync("/run/ca.pem"), headers: { authorization: "Bearer " + COMPILER_TOKEN } }
          https.get(COMPILER_URL + "/v1/health", options, (answer) => process.exit(answer.statusCode === 200 ? 0 : 1))
      interval: 3s
      timeout: 20s
      retries: 10
END
old="$(< "$control/secrets/token")"
(umask 077 && printf 'APP_IMAGE=%s\nCOMPILER_URL=https://%s:8787\nCOMPILER_TOKEN=%s\n' "$source_image" "$address" "$old" > "$app/.env")
docker compose --project-directory "$app" up --detach --wait
"$control/compile-machine.sh" token
expect "the old token is refused" 401 "$(health_with "$old")"
expect "the app is healthy with the new one" healthy \
  "$(docker inspect --format '{{.State.Health.Status}}' compile-machine-app-app-1)"
expect "the app's .env is still for its owner alone" 600 "$(stat -c %a "$app/.env")"

part "A certificate that ends soon, and the nightly run"
(cd "$control" && DAYS=20 ./certificates.sh certificate ca secrets "$address" &&
  tar --create --numeric-owner secrets | ./compile-machine.sh ssh 'cd /opt/umilka-compiler && tar --extract --numeric-owner &&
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
expect "the app needed no change" 200 "$(health_with "$(sed -n 's/^COMPILER_TOKEN=//p' "$app/.env")")"

part "A new CA, and with it a new certificate"
rm -r "$control/ca" "$control/secrets/cert.pem"
"$control/compile-machine.sh" keys
"$control/compile-machine.sh" apply
install -m 0644 "$control/ca/ca.pem" "$app/compiler-ca.pem"
docker compose --project-directory "$app" up --detach --wait --force-recreate app
expect "the app is healthy with the new CA" healthy \
  "$(docker inspect --format '{{.State.Health.Status}}' compile-machine-app-app-1)"

part "Upgrade"
set_image "${lines[0.0.2]}"
"$control/compile-machine.sh" apply
expect "both containers run the second version" "$(printf '%s\n' "$registry/umilka-compiler:0.0.2"{,})" "$(running_image)"

part "Going back"
set_image "${lines[0.0.1]}"
"$control/compile-machine.sh" apply
expect "both containers run the first version" "$(printf '%s\n' "$registry/umilka-compiler:0.0.1"{,})" "$(running_image)"

part "The machine again from nothing"
new_machine
"$control/compile-machine.sh" update
"$control/compile-machine.sh" apply
expect "the app needed no change" 200 "$(health_with "$(sed -n 's/^COMPILER_TOKEN=//p' "$app/.env")")"

part "Everything went well"
