# shellcheck shell=bash
# Machines in QEMU as deploy/compiler/create-vm.sh makes them on Proxmox, and the directory that looks after them.
# try.sh and measure.sh source this, and tests/guide/one-machine.sh for its server.
#
# QEMU stands in for Proxmox. It starts the same image with the same settings for cloud-init, and
# `restrict=on` lets nothing out of the machine, names included, from the first boot on.

repository="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
address=127.0.0.77
ssh_port=2222
work="$(mktemp -d)"
control="$work/umilka-compiler"
# The process of each machine, by its address.
declare -A running
image=""

# The size and the image are create-vm.sh's, unless the environment names others.
of_vm() { sed -nE "s/$1/\\1/p" "$repository/deploy/compiler/create-vm.sh"; }
cores="${CORES:-$(of_vm '.*--cores ([0-9]+).*')}"
memory="${MEMORY:-$(of_vm '.*--memory ([0-9]+).*')}"
disk="${DISK:-$(of_vm '^qm disk resize .* ([0-9]+)G$')}"
ubuntu="${UBUNTU:-$(of_vm '^images=(.*)$')}"
name="${UBUNTU_NAME:-$(of_vm '^image=(.*)$')}"

# What the machine may reach, and which of its ports this host reaches at its address, besides ssh.
way_out="restrict=on"
ports=(8787)

# The commands of docs/DEPLOY.md, so that what runs here is what is written there: guide <heading> [number] prints
# that block of commands below the heading.
guide() {
  awk -v heading="$1" -v wanted="${2:-1}" '
    /^ *```/ {
      if (inside) { if (printing) exit; inside = 0; next }
      inside = 1
      if (here && $1 == "```sh" && ++found == wanted) { printing = 1; indent = index($0, "`") }
      next
    }
    printing { print substr($0, indent) }
    !inside && /^#+ / { sub(/^#+ /, ""); here = ($0 == heading) }
    END { if (!printing) { print "FAILED: DEPLOY.md has no block " wanted " under " heading > "/dev/stderr"; exit 1 } }
  ' "$repository/docs/DEPLOY.md"
}

part() { printf '\n##### %s (%d s)\n' "$1" "$SECONDS"; }

# On the first machine, or on the one that $on names.
machine_ssh() { "$control/compile-machine.sh" ssh "${on:-$address}" "$@"; }

# health_with <token> [address]
health_with() {
  printf 'header = "authorization: Bearer %s"\n' "$1" | curl --config - --silent --output /dev/null \
    --write-out '%{http_code}' --cacert "$control/ca/ca.pem" "https://${2:-$address}:8787/v1/health"
}

prepare_host() {
  mkdir "$work/bin"
  # This host has an sshd of its own on port 22. The script always uses 22, so the way to the machine is here.
  printf '#!/bin/sh\nexec %s -p %s "$@"\n' "$(command -v ssh)" "$ssh_port" > "$work/bin/ssh"
  chmod +x "$work/bin/ssh"
  export PATH="$work/bin:$PATH"
  image="${UBUNTU_IMAGE:-$work/ubuntu.img}"
  [ -e "$image" ] || (cd "$work" && curl -fsSO "$ubuntu/$name" &&
    curl -fsS "$ubuntu/SHA256SUMS" | sha256sum --check --ignore-missing && mv "$name" "$image")
}

# The directory on the app's host, for the first machine: new_control <image>
new_control() {
  mkdir "$control"
  (cd "$repository/deploy/compiler" &&
    cp compile-machine.sh certificates.sh compose.yaml seccomp.json apparmor.profile "$control/" &&
    install -m 0600 .env.example "$control/.env")
  set_machines "$address"
  set_image "$1"
  "$control/compile-machine.sh" keys
}
# In .env, as an operator changes it.
set_machines() { sed -i "s|^MACHINES=.*|MACHINES=$1|" "$control/.env"; }
set_image() { sed -i "s|^COMPILER_IMAGE=.*|COMPILER_IMAGE=$1|" "$control/.env"; }

stop_machine() {
  kill "${running[$1]}"
  wait "${running[$1]}" || true
  unset "running[$1]"
}

# A machine nobody has used: the image as Ubuntu ships it, and what Proxmox gives cloud-init.
# new_machine [address]
new_machine() {
  local address="${1:-$address}" machine
  [ -z "${running[$address]:-}" ] || stop_machine "$address"
  rm -rf "$work/${address:?}"
  mkdir "$work/$address"
  cd "$work/$address" || exit
  cat > user-data <<END
#cloud-config
hostname: umilka-compiler
manage_etc_hosts: true
user: root
disable_root: False
ssh_authorized_keys:
  - $(< "$control/ssh/id_ed25519.pub")
chpasswd:
  expire: False
users:
  - default
package_upgrade: false
END
  echo "instance-id: machine-$SECONDS" > meta-data
  cloud-localds seed.img user-data meta-data
  qemu-img create -q -f qcow2 -b "$image" -F qcow2 disk.qcow2 "${disk}G"
  local port forwards="hostfwd=tcp:$address:$ssh_port-:22"
  for port in "${ports[@]}"; do forwards+=",hostfwd=tcp:$address:$port-:$port"; done
  local accelerator=(-accel "tcg,thread=multi,tb-size=384" -cpu max)
  [ ! -w /dev/kvm ] || accelerator=(-accel kvm -cpu host)
  echo "QEMU with ${accelerator[1]%%,*}: ${cores} CPU, $memory MiB of memory, $disk GB of disk"
  qemu-system-x86_64 "${accelerator[@]}" -smp "$cores" -m "$memory" -display none -monitor none -serial "file:$work/$address/console.log" \
    -device virtio-scsi-pci -drive file=disk.qcow2,if=none,id=disk,cache=unsafe -device scsi-hd,drive=disk \
    -drive file=seed.img,if=ide,format=raw,media=cdrom \
    -netdev "user,id=net,$way_out,$forwards" \
    -device virtio-net-pci,netdev=net &
  machine=$!
  running[$address]=$machine
  # The host's key comes from the console, which is where an operator compares its fingerprint.
  local waited=0
  until grep -q 'END SSH HOST KEY KEYS' console.log 2> /dev/null; do
    kill -0 "$machine" || { unset "running[$address]"; echo "FAILED: QEMU ended" >&2; exit 1; }
    waited=$((waited + 1))
    [ "$waited" -lt 600 ] || { echo "FAILED: the machine did not boot" >&2; exit 1; }
    sleep 1
  done
  tr -d '\r' < console.log | sed -n "s/^\(ssh-ed25519 [^ ]*\).*/[$address]:$ssh_port \1/p" >> "$control/ssh/known_hosts.new"
  [ ! -e "$control/ssh/known_hosts" ] || grep -vF "[$address]:" "$control/ssh/known_hosts" >> "$control/ssh/known_hosts.new" || true
  mv "$control/ssh/known_hosts.new" "$control/ssh/known_hosts"
  cd "$OLDPWD" || exit
}

# With the result of the script: what the machines said last, when that was a failure.
end_machines() {
  local console
  if [ "$1" != 0 ]; then
    for console in "$work"/*/console.log; do
      [ ! -e "$console" ] || { echo "--- the end of $console"; tail -n 30 "$console"; }
    done
  fi
  for console in "${!running[@]}"; do stop_machine "$console" 2> /dev/null; done
}
