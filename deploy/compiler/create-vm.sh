#!/usr/bin/env bash
# Makes the VM of the compile machine and its firewall rules. Runs as root on the Proxmox host.
# NOT TRIED YET on a Proxmox host: docs/COMPILE-MACHINE.md says what was tried.
#
#   create-vm.sh <id> <address/prefix> <gateway> <address of the app's host> <public ssh key file> [storage] [bridge]
#   create-vm.sh 120 192.0.2.20/24 192.0.2.1 192.0.2.10 compile-machine.pub
#
# The storage is local-lvm and the bridge vmbr0 unless you name others. It starts the VM only when the
# firewall of the datacenter is on, because without that no rule counts.
set -euo pipefail

fail() {
  echo "create-vm.sh: $*" >&2
  exit 1
}

[[ $# =~ ^[567]$ ]] ||
  fail "usage: <id> <address/prefix> <gateway> <address of the app's host> <public ssh key file> [storage] [bridge]"
id="$1" address="$2" gateway="$3" app_host="$4" key="$5" storage="${6:-local-lvm}" bridge="${7:-vmbr0}"
[ -r "$key" ] || fail "cannot read $key"
[[ "$app_host" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || fail "the app's host is not an IPv4 address: $app_host"
rules="/etc/pve/firewall/$id.fw"
[ ! -e "$rules" ] || fail "$rules exists. Is $id the right number?"
grep -qE '^enable: *1' /etc/pve/firewall/cluster.fw 2> /dev/null ||
  fail "the firewall of the datacenter is off. Read \"The firewall of Proxmox\" in docs/DEPLOY.md first"

# The minimal one has the same kernel and the same updates, and half the packages.
images=https://cloud-images.ubuntu.com/minimal/releases/noble/release
image=ubuntu-24.04-minimal-cloudimg-amd64.img
work="$(mktemp -d -p /var/tmp)"
trap 'rm -r "$work"' EXIT
(cd "$work" && curl -fsSO "$images/$image" && curl -fsS "$images/SHA256SUMS" | sha256sum --check --ignore-missing)

# The rules come first, so there is no moment without them. In, the app's host alone, for ssh and for the
# service. Out, nothing: answers to those connections still pass. That covers IPv6 and names too. ipfilter
# needs the machine's own address in a set: Proxmox does not take it from the VM's settings, and without it
# drops the machine's ARP, so nobody would find it.
cat > "$rules" <<END
[OPTIONS]
enable: 1
policy_in: DROP
policy_out: DROP
ipfilter: 1

[IPSET ipfilter-net0]
${address%/*}

[RULES]
IN ACCEPT -source $app_host -p tcp -dport 22
IN ACCEPT -source $app_host -p tcp -dport 8787
END

# Without --ciupgrade 0 the first boot waits for updates that it cannot reach. The machine starts jobs of
# strangers, so the CPU's own virtualization stays out of it.
qm create "$id" --name umilka-compiler --ostype l26 --onboot 1 \
  --cpu host,flags=-nested-virt --cores 1 --memory 1024 --balloon 0 \
  --scsihw virtio-scsi-single --scsi0 "$storage:0,import-from=$work/$image,discard=on,iothread=1" \
  --ide2 "$storage:cloudinit" --boot order=scsi0 --serial0 socket --vga serial0 \
  --net0 "virtio,bridge=$bridge,firewall=1" \
  --ciuser root --sshkeys "$key" --ciupgrade 0 --ipconfig0 "ip=$address,gw=$gateway"
qm disk resize "$id" scsi0 8G
qm start "$id"
echo "Started. This is its console. Wait for the fingerprints of its ssh keys, and leave with Ctrl+O."
# Not exec: the image in the work directory goes away afterwards.
qm terminal "$id"
