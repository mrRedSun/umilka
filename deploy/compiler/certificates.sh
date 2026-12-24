#!/usr/bin/env bash
# The private CA of the compile service, and the service's certificate. Needs openssl and nothing else.
#
#   certificates.sh ca <ca directory>
#       makes ca.key and ca.pem there, for ten years. The app pins ca.pem. Whoever has ca.key can pretend
#       to be the compile service. Nothing that runs needs it, so keep it away from the service's machine.
#
#   certificates.sh certificate <ca directory> <directory> <name or IP address>...
#       makes a new key and a certificate for these names, as key.pem and cert.pem in the directory. The
#       first name is the one in the app's COMPILER_URL. To renew, run it again: the CA stays the same,
#       so the app needs no change. DAYS says how long it is good for, 90 days unless you change it.
#
# Run by root, it gives the key to user 10001, who runs the service. Otherwise the key belongs to
# whoever ran this, and has to get that owner on the service's machine.
set -euo pipefail
umask 077

fail() {
  echo "certificates.sh: $*" >&2
  exit 1
}

new_key() { openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$1"; }

# Everything is made in here first, so that a run that fails changes nothing. It is inside the directory
# the files are for, because a rename works only within one file system.
work=""
trap '[ -z "$work" ] || rm -r "$work"' EXIT
start_work() {
  mkdir -p "$1"
  work="$(mktemp -d "$1/.new-XXXXXX")"
}

make_ca() {
  local directory="$1"
  if [ -e "$directory/ca.key" ] || [ -e "$directory/ca.pem" ]; then
    fail "$directory has a CA already. With another one the app needs another ca.pem"
  fi
  start_work "$directory"
  cat > "$work/config" <<'END'
[req]
prompt = no
distinguished_name = name
x509_extensions = ca
[name]
CN = umilka compile service CA
[ca]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign
subjectKeyIdentifier = hash
END
  new_key "$work/ca.key"
  openssl req -new -x509 -sha256 -days 3650 -config "$work/config" -key "$work/ca.key" -out "$work/ca.pem"
  chmod 0644 "$work/ca.pem"
  mv "$work/ca.key" "$work/ca.pem" "$directory/"
}

make_certificate() {
  local ca="$1" directory="$2" days="${DAYS:-90}" names="" name
  shift 2
  [[ "$days" =~ ^[1-9][0-9]{0,3}$ ]] || fail "DAYS is a number of days"
  for name in "$@"; do
    # They end up in a configuration file of openssl, so nothing but a name or an address gets through.
    if [[ "$name" =~ ^[0-9.]+$ || "$name" =~ ^[0-9a-fA-F:]*:[0-9a-fA-F:.]*$ ]]; then
      names+=",IP:$name"
    elif [[ "$name" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]]; then
      names+=",DNS:$name"
    else
      fail "not a name or an IP address: $name"
    fi
  done
  openssl x509 -in "$ca/ca.pem" -noout -checkend "$((days * 86400))" > /dev/null ||
    fail "the CA ends before this certificate would"
  start_work "$directory"
  cat > "$work/config" <<END
[req]
prompt = no
distinguished_name = name
[name]
CN = umilka compile service
[service]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = ${names#,}
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
END
  new_key "$work/key.pem"
  openssl req -new -config "$work/config" -key "$work/key.pem" -out "$work/request"
  openssl x509 -req -sha256 -days "$days" -in "$work/request" -CA "$ca/ca.pem" -CAkey "$ca/ca.key" \
    -set_serial "0x$(openssl rand -hex 16)" -extfile "$work/config" -extensions service \
    -out "$work/cert.pem" 2> "$work/said" || fail "$(cat "$work/said")"
  # Finds a ca.key and a ca.pem that do not belong together.
  openssl verify -purpose sslserver -CAfile "$ca/ca.pem" "$work/cert.pem" > /dev/null
  chmod 0400 "$work/key.pem"
  chmod 0644 "$work/cert.pem"
  [ "$(id -u)" != 0 ] || chown 10001:10001 "$work/key.pem"
  mv -f "$work/key.pem" "$work/cert.pem" "$directory/"
  openssl x509 -in "$directory/cert.pem" -noout -enddate
}

case "${1:-}:$#" in
  ca:2) make_ca "$2" ;;
  certificate:[4-9] | certificate:[1-9][0-9]) make_certificate "${@:2}" ;;
  *) fail "usage: ca <ca directory> | certificate <ca directory> <directory> <name or IP address>..." ;;
esac
