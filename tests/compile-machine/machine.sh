# shellcheck shell=bash
# A machine in QEMU as deploy/compiler/create-vm.sh makes it on Proxmox, and the directory that looks after it.
# try.sh and measure.sh source this.
#
# QEMU stands in for Proxmox. It starts the same image with the same settings for cloud-init, and
# `restrict=on` lets nothing out of the machine, names included, from the first boot on.

repository="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
address=127.0.0.77
ssh_port=2222
work="$(mktemp -d)"
control="$work/umilka-compiler"
machine=""
image=""

# The size and the image are create-vm.sh's, unless the environment names others.
of_vm() { sed -nE "s/$1/\\1/p" "$repository/deploy/compiler/create-vm.sh"; }
cores="${CORES:-$(of_vm '.*--cores ([0-9]+).*')}"
memory="${MEMORY:-$(of_vm '.*--memory ([0-9]+).*')}"
disk="${DISK:-$(of_vm '^qm disk resize .* ([0-9]+)G$')}"
ubuntu="${UBUNTU:-$(of_vm '^images=(.*)$')}"
name="${UBUNTU_NAME:-$(of_vm '^image=(.*)$')}"

part() { printf '\n##### %s (%d s)\n' "$1" "$SECONDS"; }

machine_ssh() { "$control/compile-machine.sh" ssh "$@"; }

health_with() {
  printf 'header = "authorization: Bearer %s"\n' "$1" | curl --config - --silent --output /dev/null \
    --write-out '%{http_code}' --cacert "$control/ca/ca.pem" "https://$address:8787/v1/health"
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
  sed -i "s|^MACHINE=.*|MACHINE=$address|" "$control/.env"
  set_image "$1"
  "$control/compile-machine.sh" keys
}
# In .env, as an operator changes it.
set_image() { sed -i "s|^COMPILER_IMAGE=.*|COMPILER_IMAGE=$1|" "$control/.env"; }

# A machine nobody has used: the image as Ubuntu ships it, and what Proxmox gives cloud-init.
new_machine() {
  cd "$work" || exit
  if [ -n "$machine" ]; then kill "$machine"; wait "$machine" || true; fi
  rm -f disk.qcow2 console.log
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
  local accelerator=(-accel "tcg,thread=multi,tb-size=384" -cpu max)
  [ ! -w /dev/kvm ] || accelerator=(-accel kvm -cpu host)
  echo "QEMU with ${accelerator[1]%%,*}: ${cores} CPU, $memory MiB of memory, $disk GB of disk"
  qemu-system-x86_64 "${accelerator[@]}" -smp "$cores" -m "$memory" -display none -monitor none -serial "file:$work/console.log" \
    -device virtio-scsi-pci -drive file=disk.qcow2,if=none,id=disk,cache=unsafe -device scsi-hd,drive=disk \
    -drive file=seed.img,if=ide,format=raw,media=cdrom \
    -netdev "user,id=net,restrict=on,hostfwd=tcp:$address:$ssh_port-:22,hostfwd=tcp:$address:8787-:8787" \
    -device virtio-net-pci,netdev=net &
  machine=$!
  # The host's key comes from the console, which is where an operator compares its fingerprint.
  local waited=0
  until grep -q 'END SSH HOST KEY KEYS' console.log 2> /dev/null; do
    kill -0 "$machine" || { machine=""; echo "FAILED: QEMU ended" >&2; exit 1; }
    waited=$((waited + 1))
    [ "$waited" -lt 600 ] || { echo "FAILED: the machine did not boot" >&2; exit 1; }
    sleep 1
  done
  tr -d '\r' < console.log | sed -n "s/^\(ssh-ed25519 [^ ]*\).*/[$address]:$ssh_port \1/p" > "$control/ssh/known_hosts"
  cd "$OLDPWD" || exit
}

# With the result of the script: what the machine said last, when that was a failure.
end_machine() {
  if [ "$1" != 0 ] && [ -e "$work/console.log" ]; then
    echo "--- the end of the machine's console"
    tail -n 30 "$work/console.log"
  fi
  [ -z "$machine" ] || { kill "$machine" && wait "$machine"; } 2> /dev/null || true
}
