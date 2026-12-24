#!/usr/bin/env bash
# Looks after the compile machine from the app's host. docs/COMPILE-MACHINE.md is the way to use it.
#
#   compile-machine.sh keys      makes the ssh key, the private CA and the token, once
#   compile-machine.sh update    puts Ubuntu's updates and Docker on the machine. Restarts it if they need that
#   compile-machine.sh apply     makes the machine run what this directory says, and checks it
#   compile-machine.sh check     asks for its health over https, and looks for a way out of the machine
#   compile-machine.sh nightly   a new certificate when the old one ends within 30 days, update, check
#   compile-machine.sh token     gives the machine and the app a new token
#   compile-machine.sh ssh ...   a shell on the machine, or one command
#
# The machine cannot reach anything, and needs not to: images and files go to it over ssh, and `update`
# lends it a way to Ubuntu's two archives that ends with the connection.
#
# This directory is the only place with settings: .env, ca/, secrets/ and ssh/. The machine holds copies of
# what it needs, never the CA's key, and can be built again from here.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

directory=/opt/umilka-compiler
archives="archive.ubuntu.com:80 security.ubuntu.com:80"
renew_within_days=30

fail() {
  echo "compile-machine.sh: $*" >&2
  exit 1
}
say() { echo "== $*"; }

# Nothing from the ssh configuration of whoever runs this. The host key has to be known: the first
# connection asks a person, and later ones never do.
connect() {
  ssh -F /dev/null -i ssh/id_ed25519 -o IdentitiesOnly=yes -o UserKnownHostsFile=ssh/known_hosts \
    -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=8 "$@"
}
on_machine() { connect "root@$MACHINE" "$@"; }

make_keys() {
  mkdir -p ssh secrets
  [ -e ssh/id_ed25519 ] || ssh-keygen -q -t ed25519 -N "" -C umilka-compile-machine -f ssh/id_ed25519
  [ -e ca/ca.pem ] || ./certificates.sh ca ca
  [ -e secrets/token ] || make_token
  say "The public key for the machine:"
  cat ssh/id_ed25519.pub
}

make_token() {
  openssl rand -hex 32 > secrets/token.new
  chown 10001:10001 secrets/token.new
  chmod 0400 secrets/token.new
  mv -f secrets/token.new secrets/token
}

# Runs on the machine. A list that could not be fetched is an error here, where apt would only warn. An
# upgrade that a lost connection stopped goes on first.
# shellcheck disable=SC2016
on_machine_update='
set -eu
cloud-init status --wait > /dev/null || true
systemctl disable --now --quiet apt-daily.timer apt-daily-upgrade.timer
export DEBIAN_FRONTEND=noninteractive
dpkg --configure -a
get() {
  apt-get --yes --quiet=2 -o Acquire::http::Proxy=socks5h://127.0.0.1:1080 -o APT::Update::Error-Mode=any \
    -o DPkg::Lock::Timeout=300 -o Dpkg::Options::=--force-confold "$@"
}
get update
get full-upgrade
get install docker.io docker-compose-v2
get autoremove --purge
get clean
'

update() {
  say "Updates for $MACHINE"
  # No time server is in reach either, so the clock comes from here. -R makes this ssh a proxy for the
  # machine, and PermitRemoteOpen limits it to the archives.
  connect -n -R 127.0.0.1:1080 -o ExitOnForwardFailure=yes -o "PermitRemoteOpen=$archives" "root@$MACHINE" \
    "date --utc --set=@$(date +%s) > /dev/null; $on_machine_update"
  if on_machine -n test -e /run/reboot-required; then restart; fi
}

boot_id() { on_machine -n cat /proc/sys/kernel/random/boot_id 2> /dev/null; }

restart() {
  say "Restarting $MACHINE"
  local before now
  before="$(boot_id)"
  on_machine -n systemctl reboot || true
  for _ in {1..60}; do
    sleep 5
    now="$(boot_id)" || continue
    [ "$now" = "$before" ] || return 0
  done
  fail "$MACHINE did not come back after a restart"
}

# Whether the certificate on standard input is good for so many days more.
lasts() { openssl x509 -noout -checkend "$(($1 * 86400))" > /dev/null 2>&1; }

apply() {
  [[ "${COMPILER_IMAGE:-}" =~ ^[a-z0-9.:/_-]+:[A-Za-z0-9._-]+(@sha256:[0-9a-f]{64})?$ ]] ||
    fail "COMPILER_IMAGE in .env is not an image with a version, like the line in the release notes"
  if [ ! -e secrets/token ] || [ ! -e ca/ca.pem ]; then fail "no token or no CA in here. Run: compile-machine.sh keys"; fi
  if [ ! -e secrets/cert.pem ] || ! lasts "$renew_within_days" < secrets/cert.pem; then
    ./certificates.sh certificate ca secrets "$MACHINE"
  fi

  # Docker checks the digest here. On the machine the version is enough: nobody but this script loads an
  # image there, and an image that was loaded has no digest of a registry.
  local tag="${COMPILER_IMAGE%@*}"
  if ! on_machine -n docker image inspect "$tag" > /dev/null 2>&1; then
    say "Sending $tag"
    docker image inspect "$COMPILER_IMAGE" > /dev/null 2>&1 || docker pull --quiet "$COMPILER_IMAGE"
    [ "$tag" = "$COMPILER_IMAGE" ] || docker tag "$COMPILER_IMAGE" "$tag"
    docker save "$tag" | on_machine docker load
  fi

  say "Starting $tag"
  on_machine -n "install -d -m 0700 $directory && rm -rf $directory/secrets"
  tar --create --numeric-owner compose.yaml seccomp.json apparmor.profile secrets |
    on_machine "tar --extract --numeric-owner --same-permissions --directory $directory"
  # It listens on every address the machine has, so that a restart never waits for one of them.
  { grep -E '^(COMPILER_SLOTS|COMPILER_QUEUE|JAIL_MEMORY)=' .env || true
    printf 'COMPILER_IMAGE=%s\nCOMPILER_LISTEN=0.0.0.0:8787\n' "$tag"; } | on_machine "cat > $directory/.env"
  # What is in /etc/apparmor.d is loaded at every boot, before Docker starts. Images that nothing uses go:
  # going back sends the old one again.
  on_machine -n "set -e; cd $directory
    install -m 0644 apparmor.profile /etc/apparmor.d/umilka-jail
    apparmor_parser --replace /etc/apparmor.d/umilka-jail
    docker compose up --detach --wait --wait-timeout 300 --force-recreate --pull never --quiet-pull ||
      { docker compose logs --no-log-prefix --tail 20; exit 1; }
    docker image prune --all --force > /dev/null"
  check 30
}

# The certificate that the service shows, which is not always the one in here. One that has ended counts
# too, or the nightly run would never replace it.
fetch_certificate() {
  openssl s_client -connect "$MACHINE:8787" < /dev/null 2> /dev/null | openssl x509 2> /dev/null
}

# Waits so many seconds for the first healthy answer: a busy machine or one that just started needs a moment.
check() {
  say "Checking $MACHINE"
  local health
  # The token goes through a pipe, because others can see arguments.
  health="$(printf 'header = "authorization: Bearer %s"\n' "$(< secrets/token)" |
    curl --config - --silent --show-error --fail --cacert ca/ca.pem --max-time 20 \
      --retry "$(($1 / 3))" --retry-delay 3 --retry-all-errors --retry-max-time "$1" "https://$MACHINE:8787/v1/health")" ||
    fail "no healthy answer from https://$MACHINE:8787"
  echo "$health"
  [[ "$health" == *'"jail":"nsjail"'* ]] || fail "its jail is not nsjail"
  local certificate way_out
  certificate="$(fetch_certificate)" || fail "it shows no certificate"
  openssl x509 -noout -enddate <<< "$certificate"
  lasts "$((renew_within_days - 1))" <<< "$certificate" || fail "its certificate ends within $renew_within_days days"
  # A public address, and a name.
  way_out="$(on_machine -n "if { timeout 5 bash -c '< /dev/tcp/1.1.1.1/443' || timeout 5 getent ahosts ubuntu.com; } \
    > /dev/null 2>&1; then echo open; else echo closed; fi")"
  [ "$way_out" = closed ] || fail "the machine can reach the internet: its firewall is not in force"
  echo "no way out of the machine"
}

nightly() {
  # The certificate first, so that updates that fail for weeks do not let it end.
  local certificate
  if certificate="$(fetch_certificate)" && ! lasts "$renew_within_days" <<< "$certificate"; then
    say "A new certificate"
    apply
  fi
  update
  check 240
}

# When it stops half way, the machine and the app may have different ones. Run it again.
new_token() {
  local app="${APP_DIRECTORY:-/opt/umilka}"
  grep -q '^COMPILER_TOKEN=' "$app/.env" || fail "$app/.env has no line COMPILER_TOKEN="
  make_token
  apply
  say "The app's token"
  # Through a file descriptor, because others can see arguments.
  sed -i -f <(printf 's/^COMPILER_TOKEN=.*/COMPILER_TOKEN=%s/\n' "$(< secrets/token)") "$app/.env"
  (cd "$app" && docker compose up --detach --wait)
}

[ "$(id -u)" = 0 ] || fail "run it as root: the service's key and token belong to a user of their own"
command="${1:-}"
case "$command:$#" in
  keys:1) make_keys; exit ;;
  update:1 | apply:1 | check:1 | nightly:1 | token:1 | ssh:*) ;;
  *) fail "usage: keys | update | apply | check | nightly | token | ssh [command]" ;;
esac

[ -e .env ] || fail "no .env in here. Copy .env.example and fill it in"
# shellcheck source=/dev/null
. ./.env
[[ "${MACHINE:-}" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || fail "MACHINE in .env is not an IPv4 address"
if [ "$command" = ssh ]; then
  shift
  on_machine "$@"
  exit
fi
# The nightly run and a person do not get in each other's way.
exec 9> .lock
flock --nonblock 9 || fail "it is running already"
case "$command" in
  update) update ;;
  apply) apply ;;
  check) check 30 ;;
  nightly) nightly ;;
  token) new_token ;;
esac
