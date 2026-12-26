#!/usr/bin/env bash
# Follows docs/DEPLOY.md for "Everything on one machine" on a fresh Ubuntu 24.04 server in QEMU, from the first
# command to the last. The commands come out of the guide itself. Where the guide opens an editor, this writes
# the lines that the guide shows.
#
#   sudo tests/guide/one-machine.sh
#
# Needs /dev/kvm, 4 GB of memory, 30 GB in TMPDIR, Node, Chromium for Playwright, qemu-system-x86, qemu-utils and
# cloud-image-utils. It builds both images on that server.
#
# What stands in: this checkout for the repository on GitHub, as version v0.3.0; an identity provider of our own
# with a private CA; and Pebble for Let's Encrypt, which does not look whether the name leads to the server.
set -euo pipefail

# As the guide asks for them.
export CORES="${CORES:-4}" MEMORY="${MEMORY:-4096}" DISK="${DISK:-20}"
export UBUNTU=https://cloud-images.ubuntu.com/noble/current UBUNTU_NAME=noble-server-cloudimg-amd64.img
# shellcheck source=tests/compile-machine/machine.sh
. "$(dirname "$0")/../compile-machine/machine.sh"
way_out="restrict=off"
ports=(80 443 8443)
clean_up() {
  local result=$?
  # shellcheck disable=SC2016 # The loop runs on the server.
  [ "$result" = 0 ] || on_server 'for name in $(docker ps --all --format "{{.Names}}"); do
    echo "--- $name"; docker logs --tail 30 "$name" 2>&1; done' || true
  end_machines "$result"
  rm -rf "$work"
  exit "$result"
}
trap clean_up EXIT

on_server() {
  ssh -F /dev/null -i "$control/ssh/id_ed25519" -o UserKnownHostsFile="$control/ssh/known_hosts" \
    -o LogLevel=ERROR "root@$address" "$@"
}
# The reader has one shell, so each block begins in the directory where the one before ended.
follow() {
  local block
  block="$(guide "$@" | grep -v '^ *editor ')"
  printf '\n$ %s\n' "${block//$'\n'/$'\n'$ }"
  on_server "cat > /root/.block; cd \"\$(cat /root/.here 2> /dev/null || echo /root)\"
    trap 'pwd > /root/.here' EXIT; set -eo pipefail; . /root/.block" <<< "$block"
}
# The lines that the guide shows for .env, with the values for what is in <angle brackets>: fill <heading> <number>
fill() {
  local block name value
  block="$(guide "$@")"
  while IFS='=' read -r name value; do
    case "$name" in
      SECRET_KEY) value="'$(openssl rand -base64 32)'" ;;
      OIDC_ISSUER) value="$issuer" ;;
      OIDC_CLIENT_ID) value=umilka ;;
      OIDC_CLIENT_SECRET) value="'a secret, with: signs & spaces'" ;;
    esac
    on_server "grep -qE '^#?$name=' /opt/umilka/.env && sed -i -E '/^#?$name=/d' /opt/umilka/.env && cat >> /opt/umilka/.env" <<< "$name=$value"
  done <<< "$block"
}
says() {
  [[ "$2" == *"$3"* ]] || { printf 'FAILED: %s: %s\n' "$1" "$2" >&2; exit 1; }
  echo "ok: $1"
}

part "A server that nobody has used, and what stands in for the internet"
prepare_host
mkdir -p "$control/ssh"
ssh-keygen -q -t ed25519 -N "" -f "$control/ssh/id_ed25519"
new_machine "$address"
on_server 'cloud-init status --wait > /dev/null || true; free -m | sed -n 2p; df -h / | tail -n 1'
issuer=https://id.example.com:8443
mkdir "$work/source"
git -C "$repository" -c "safe.directory=$repository" archive HEAD | tar --extract --directory "$work/source"
(cd "$work/source" && git init -q && git add -A &&
  git -c user.name=trial -c user.email=trial@example.com commit -qm trial && git tag v0.3.0)
"$repository/deploy/compiler/certificates.sh" ca "$work/ca" > /dev/null
"$repository/deploy/compiler/certificates.sh" certificate "$work/ca" "$work/id" id.example.com > /dev/null
# The stand-in runs as the app's user.
chmod 0755 "$work/id"
chmod 0644 "$work/id/key.pem"
tar --create --directory "$work" source ca/ca.pem id | on_server 'mkdir trial && tar --extract --no-same-owner --directory trial
  git config --global url.file:///root/trial/source.insteadOf https://github.com/mrRedSun/umilka.git
  echo "127.0.0.1 umilka.example.com id.example.com" >> /etc/hosts
  cp trial/ca/ca.pem /usr/local/share/ca-certificates/trial.crt; update-ca-certificates > /dev/null 2>&1'

part "1. Docker"
follow "1. Docker"

part "2. The files and the images"
follow "2. The files and the images" 1
follow "2. The files and the images" 2
on_server 'df -h / | tail -n 1'

part "3. The identity provider"
on_server "docker run --detach --restart always --name id --network host --volume /root/trial:/repo:ro --entrypoint /nodejs/bin/node \
  umilka/umilka-app:v0.3.0 /repo/source/tests/guide/issuer.ts $issuer /repo/id > /dev/null
  docker run --detach --name pebble --network host --env PEBBLE_VA_ALWAYS_VALID=1 ghcr.io/letsencrypt/pebble:2.8.0 > /dev/null
  mkdir -p /root/.config/letsencrypt; printf 'server = https://localhost:14000/dir\nno-verify-ssl = true\n' > /root/.config/letsencrypt/cli.ini
  sleep 5; curl -sk https://localhost:15000/roots/0 > /usr/local/share/ca-certificates/pebble.crt; update-ca-certificates > /dev/null 2>&1"
# With the reader's own value in the place of the example.
says "the provider names itself" "$(on_server "$(guide "3. The identity provider" | sed "s|https://id.example.com|$issuer|")")" "$issuer"

part "4. The settings"
follow "4. The settings" 1
fill "4. The settings" 3

part "5a. The compiler on the same machine"
follow "5a. The compiler on the same machine" 1
fill "5a. The compiler on the same machine" 2
# As OPERATIONS.md says for a provider with a private CA. The name leads to this server.
on_server 'cp trial/ca/ca.pem /opt/umilka/issuer-ca.pem; cat > /opt/umilka/compose.override.yaml
  sed -i "s/^COMPOSE_FILE=.*/&:compose.override.yaml/" /opt/umilka/.env' <<'END'
services:
  app:
    environment: { NODE_EXTRA_CA_CERTS: /run/issuer-ca.pem }
    configs:
      - { source: issuer-ca, target: /run/issuer-ca.pem }
    extra_hosts: ["id.example.com:host-gateway"]
configs:
  issuer-ca: { file: ./issuer-ca.pem }
END

part "6. Start the app"
follow "6. Start the app" 1
said="$(follow "6. Start the app" 3)"
echo "$said"
says "the app is healthy" "$said" $'\nok'
says "the app has its compiler" "$said" "a compile worker is up"

part "7. The address and https"
follow "7. The address and https" 1
# Without what goes to stderr: the progress of curl would end up in the middle of the answer.
said="$(follow "7. The address and https" 2)" || { echo "$said"; on_server 'tail -n 60 /var/log/letsencrypt/letsencrypt.log'; exit 1; }
echo "$said"
says "the site answers over https" "$said" $'\nok'

part "8. The first admin, and 9. The first learner"
says "the log has the link" "$(follow "8. The first admin")" "https://umilka.example.com/setup#"
export SERVER="$address" ON_SERVER="$work/on-server"
printf '#!/bin/sh\nexec %q -F /dev/null -i %q -o UserKnownHostsFile=%q root@%s "$@"\n' \
  "$work/bin/ssh" "$control/ssh/id_ed25519" "$control/ssh/known_hosts" "$address" > "$ON_SERVER"
chmod +x "$ON_SERVER"
(cd "$repository" && node node_modules/vitest/vitest.mjs run --config tests/guide/vitest.config.ts)

part "10. Backups"
said="$(follow "10. Backups")"
echo "$said"
says "there is a copy" "$said" "app-20"

part "11. Is all of it right?"
on_server reboot || true
sleep 10
for _ in {1..60}; do
  [ "$(curl -sk --max-time 5 --resolve "umilka.example.com:443:$address" https://umilka.example.com/healthz)" != ok ] || break
  sleep 2
done
says "the site is back after a restart" \
  "$(curl -sk --max-time 5 --resolve "umilka.example.com:443:$address" https://umilka.example.com/healthz)" ok
sleep 10
on_server 'docker ps --format "{{.Names}} {{.Status}}"; free -m | sed -n 2p; df -h / | tail -n 1'
says "and so is its compiler" "$(on_server 'cd /opt/umilka && docker compose logs --no-log-prefix --since 2m app')" "a compile worker is up"
says "the copy is planned" "$(follow "11. Is all of it right?")" umilka-backup.timer

part "Everything went well"
