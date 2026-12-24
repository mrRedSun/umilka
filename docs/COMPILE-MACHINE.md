# The compile machine

How to set up the machine that compiles learners' programs, from nothing, and how to look after it. It is a
VM on Proxmox with Ubuntu 24.04. [ADR 0002](adr/0002-nsjail-per-job-inside-a-dedicated-vm.md) says why it is a
machine of its own. [OPERATIONS.md](OPERATIONS.md) is the same kind of document for the app.

You do nearly everything on **the app's host**, in the directory `/opt/umilka-compiler`. It has all settings,
keys and secrets. The machine holds copies of what it needs and nothing else, so you never repair it: you
[build it again](#build-it-again-from-nothing).

Nothing gets out of the machine, and only the app's host gets in. Its updates and images come over ssh from
the app's host. [Below](#how-updates-and-images-get-in) is why.

Addresses here are placeholders:

| Address | What it is |
| --- | --- |
| `192.0.2.10` | the app's host |
| `192.0.2.20` | the compile machine |
| `192.0.2.1` | the gateway of their network |

**The steps on Proxmox are not tried yet**: `create-vm.sh`, and the firewall. They are marked. The others were
followed on a fresh Ubuntu 24.04 machine, with a few gaps. [What was tried](#what-was-tried) names them.

## What you need

- A host with Proxmox VE 9.1 or later, one CPU core, 1 GiB of memory and 8 GB of disk to spare, and root on it.
  [Below](#why-this-size) is why that is enough.
- A free, fixed IPv4 address for the machine, and one for the app's host.
- On the app's host: root, Docker 28 or later, `openssl`, `curl`, and OpenSSH 8.5 or later. Check the last one
  with `ssh -V`.
- Access to the images. Sign in on the app's host as [OPERATIONS.md](OPERATIONS.md#what-you-need) says. The
  machine never signs in anywhere.
- A checkout of this repository on the app's host, at the tag of the release you install.

## Install

About an hour, most of it waiting.

### 1. The directory and the keys

On the app's host, as root (`sudo -i`), in the checkout:

```sh
install -d -m 0700 /opt/umilka-compiler
cd deploy/compiler
cp compile-machine.sh certificates.sh compose.yaml seccomp.json apparmor.profile /opt/umilka-compiler/
install -m 0600 .env.example /opt/umilka-compiler/.env
cd /opt/umilka-compiler
./compile-machine.sh keys
```

The last command makes an ssh key, a private CA that is good for ten years, and the token. You see a line that
begins with `ssh-ed25519`. That is the public key; step 3 needs it.

Fill in two lines of `.env`. `COMPILER_IMAGE` is the line from the [release notes](RELEASES.md), version and
digest:

```sh
MACHINE=192.0.2.20
COMPILER_IMAGE=ghcr.io/mrredsun/umilka-compiler:0.1.0@sha256:<digest>
```

### 2. The firewall of Proxmox

*Not tried yet.*

The rules of a VM count only when the firewall of the datacenter is on. If it is on already, go to step 3.

**Turning it on can lock you out of Proxmox.** It then drops what comes in to the Proxmox host itself, except
from its own network. So, in the web interface, in this order:

1. Datacenter, Firewall, IPSet: make a set with the name `management`. Add the address you work from.
2. Keep a root shell on the Proxmox host open.
3. Datacenter, Firewall, Options: set Firewall to Yes.
4. Open the web interface in a second window. When it does not load, run `pve-firewall stop` in the open shell
   and correct the set.

`pve-firewall status` now says `Status: enabled/running`. Other VMs keep working as before: each has a switch
of its own.

### 3. The VM

*Not tried yet.*

Copy `deploy/compiler/create-vm.sh` to the Proxmox host. Put the public key from step 1 next to it, in a file
`compile-machine.pub`. Then, as root on the Proxmox host, with a VM number that is free:

```sh
./create-vm.sh 120 192.0.2.20/24 192.0.2.1 192.0.2.10 compile-machine.pub
```

The arguments are the number, the machine's address, the gateway, the address of the app's host and the key.
The storage is `local-lvm` and the bridge `vmbr0`. Name others after the key if yours differ.

It downloads Ubuntu's image, checks it, writes the [firewall's rules](#the-firewall), makes the VM and shows
its console. After a minute or two there is a block that begins with `BEGIN SSH HOST KEY FINGERPRINTS`. Copy
the `SHA256:...` of the line that ends in `(ED25519)`. Leave the console with Ctrl+O.

### 4. The first connection

Back on the app's host, in `/opt/umilka-compiler`:

```sh
./compile-machine.sh ssh uptime
```

It says that the host is not known, and asks. Paste the `SHA256:...` from the console as the answer. ssh compares
the two and goes on only when they are the same. You see one line with the machine's uptime. It never asks again.

### 5. Updates and Docker

```sh
./compile-machine.sh update
```

This installs all of Ubuntu's updates and Docker, and restarts the machine if they need that. It takes a few
minutes. It ends without a word about an error. If it stops half way, run it again.

### 6. The service

```sh
./compile-machine.sh apply
```

It makes the certificate, sends the image and the files, starts the service and checks it. The end looks like this:

```
== Checking 192.0.2.20
{"profiles":["rust-wasip1-v1"],"jail":"nsjail"}
notAfter=Mar 24 11:17:40 2027 GMT
no way out of the machine
```

- `"jail":"nsjail"` came over https, from a service that had compiled a program in its jail a moment ago.
- `notAfter` is the last day of the certificate.
- The last line means that the machine tried an address on the internet and a name, and reached neither.

`./compile-machine.sh check` shows the same at any time, and changes nothing.

Now the other direction, from a machine that is **not** the app's host. Both have to run into the time limit:

```sh
curl --max-time 5 --insecure https://192.0.2.20:8787/v1/health
ssh -o ConnectTimeout=5 root@192.0.2.20
```

### 7. The app

The app needs the CA's certificate, the address and the token. With the app in `/opt/umilka`:

```sh
install -m 0644 ca/ca.pem /opt/umilka/compiler-ca.pem
cat secrets/token
```

In `/opt/umilka/.env`, set these two. The token is what the last command printed:

```sh
COMPILER_URL=https://192.0.2.20:8787
COMPILER_TOKEN=<the token>
```

Then go on with [the app's own installation](OPERATIONS.md#install), or, if it runs already:

```sh
cd /opt/umilka && docker compose up --detach --wait
```

### 8. Every night

Do not leave this out. Without it the machine gets no security updates, and its certificate ends after 90 days.
In the checkout's `deploy/compiler`:

```sh
cp umilka-compile-machine.service umilka-compile-machine.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now umilka-compile-machine.timer
systemctl start umilka-compile-machine.service      # the first one, now
journalctl -u umilka-compile-machine.service -n 20
```

The last lines are those of the check in step 6.

Then keep a copy of `/opt/umilka-compiler` where the copy of the app's `SECRET_KEY` is. It holds secrets.

## What happens every night

At about 04:30 the app's host runs `compile-machine.sh nightly`:

1. If the certificate ends within 30 days, it makes a new one and restarts the service.
2. It installs Ubuntu's updates, and restarts the machine if they need that.
3. It does the check of step 6.

A restart takes a minute or two. A learner who compiles in that time is told to try again.

When anything of that fails, the unit is in `systemctl --failed`. A certificate that cannot be renewed fails
there **every night for 30 days** before it ends.

To hear about it, set up a monitor that expects a call every day. This is the same as for
[the app's backup](OPERATIONS.md#when-a-night-has-no-good-copy), with an address of its own, in
`/opt/umilka-compiler/monitor.conf`:

```sh
install -m 0600 /dev/null monitor.conf
editor monitor.conf                                 # url = "https://monitor.example.com/<secret>"
systemctl start umilka-compile-machine.service      # the call arrives now
```

The call comes only after a good night. So the alarm also goes off when the app's host was off, or when the
timer was never enabled. When it does, look at what is wrong:

```sh
journalctl -u umilka-compile-machine.service -n 50
```

| It says | What to do |
| --- | --- |
| `no healthy answer from ...` | Read the [logs](#look-inside). |
| `Connection timed out` | The VM is off, or the firewall has another address for the app's host. |
| `Host key verification failed` | Another machine answers at this address. If you [built it again](#build-it-again-from-nothing), do its step 2. If not, find out who that is. |
| `its firewall is not in force` | Look at [the firewall](#the-firewall) at once. |
| `the CA ends before this certificate would` | Make a [new CA](#a-new-ca). |

To see that the timer runs at all: `systemctl list-timers umilka-compile-machine.timer`.

## Look inside

All of this runs on the app's host, in `/opt/umilka-compiler`.

```sh
./compile-machine.sh ssh docker ps                                            # healthy or not
./compile-machine.sh ssh docker logs --tail 50 umilka-compiler-jail-1         # the jail: a missing wall has a name here
./compile-machine.sh ssh docker logs --tail 50 umilka-compiler-compiler-1     # the service
./compile-machine.sh ssh                                                      # a shell. Leave with exit
```

This is the administrator's only way in. The machine has no password, so Proxmox's console shows it start and
lets nobody in. When ssh does not work any more, build the machine again.

What you change by hand on the machine is gone after the next `apply`. Change it here.

## A new token

When somebody may have seen it, or when a person with access leaves:

```sh
./compile-machine.sh token
```

It makes a token, gives it to the machine, writes it into `/opt/umilka/.env` and restarts the app. Compiling
fails for the seconds in between. If it stops half way, run it again: only then do both have the same one.

An app in another directory: set `APP_DIRECTORY` in `.env` first.

## A new certificate

It renews itself. To do it now, for example because somebody may have seen its key:

```sh
rm secrets/cert.pem
./compile-machine.sh apply
```

The check at the end shows the new `notAfter`. The app needs no change.

### A new CA

After ten years, or when somebody may have seen `ca/ca.key`. Compiling fails from the second command to the last:

```sh
rm -r ca secrets/cert.pem
./compile-machine.sh keys
./compile-machine.sh apply
install -m 0644 ca/ca.pem /opt/umilka/compiler-ca.pem
cd /opt/umilka && docker compose up --detach --wait --force-recreate app
```

## Upgrade

Upgrade this machine first, then the app.

1. Write down the image that runs now.

   ```sh
   cd /opt/umilka-compiler
   grep COMPILER_IMAGE .env
   ```

2. The release notes name the files under `deploy/compiler` that changed. When there are none, go to step 3.
   Otherwise keep the old ones, then copy the new ones from a checkout of the new release:

   ```sh
   install -d previous
   cp compile-machine.sh certificates.sh compose.yaml seccomp.json apparmor.profile previous/
   cd <checkout>/deploy/compiler
   cp compile-machine.sh certificates.sh compose.yaml seccomp.json apparmor.profile /opt/umilka-compiler/
   cd /opt/umilka-compiler
   ```

   Compare `.env.example` with your `.env`, and take over what is new.

3. Change `COMPILER_IMAGE` in `.env` to the line in the release notes. Then:

   ```sh
   ./compile-machine.sh apply
   ```

It ends with the check. Jobs that run at that moment are interrupted.

## Go back

Set `COMPILER_IMAGE` in `.env` to the image you wrote down. If you changed files, put the old ones back. Then:

```sh
cp previous/* .                  # only if you changed files
./compile-machine.sh apply
```

It ends with the check. The machine keeps no data, so nothing is lost.

## Build it again from nothing

When it is broken, when somebody may have broken into it, or before Ubuntu 24.04 gets no more updates in 2029.
The token, the CA and the app stay as they are.

1. On the Proxmox host. *Not tried yet.* The first two commands delete the machine. Look at its name first:

   ```sh
   qm config 120 | grep name        # umilka-compiler
   qm stop 120
   qm destroy 120
   rm -f /etc/pve/firewall/120.fw
   ```

   Then do [step 3](#3-the-vm) of the installation.
2. On the app's host, forget the old machine's key, and do steps 4 to 6:

   ```sh
   cd /opt/umilka-compiler
   rm ssh/known_hosts
   ./compile-machine.sh ssh uptime
   ./compile-machine.sh update
   ./compile-machine.sh apply
   ```

After a break-in, also make a [new token](#a-new-token) and a [new certificate](#a-new-certificate).

**When the app's host is lost**, put your copy of `/opt/umilka-compiler` on the new one. If its address changed,
change it in `/etc/pve/firewall/120.fw`. Without a copy, start with step 1 of the installation and build the
machine again: it takes no other key.

## The firewall

*Not tried yet.* `create-vm.sh` writes this to `/etc/pve/firewall/120.fw` before the VM exists. Proxmox reads it
again by itself when you change it.

```
[OPTIONS]
enable: 1
policy_in: DROP
policy_out: DROP
ipfilter: 1

[IPSET ipfilter-net0]
192.0.2.20

[RULES]
IN ACCEPT -source 192.0.2.10 -p tcp -dport 22
IN ACCEPT -source 192.0.2.10 -p tcp -dport 8787
```

- **In:** only the app's host, on the compiler's port and on ssh. ssh is the administrator's way in.
- **Out:** nothing. There is no rule for names (DNS) or time (NTP). Answers to the app's host pass, because they
  belong to a connection that it opened.
- `ipfilter` and its set keep the machine from using another address than its own. When you give the machine
  another address, change it in the set too, or nobody reaches it.

The rules are Proxmox's and not the machine's, so that nobody who breaks into the machine can change them.

## How updates and images get in

The machine has to have security updates and may not reach out. These are the ways to have both:

| Way | What it costs |
| --- | --- |
| **The app's host brings them, over ssh. This is what we do.** | The app's host can log in to the machine as root. When its timer stops, updates stop. |
| Open the firewall for an hour each night | For that hour a break-in has the whole internet and your network. A script on the Proxmox host has to close it again, and nobody notices when it did not. |
| Open it for the addresses of Ubuntu and ghcr.io only | Those addresses change without notice, so updates stop one day. It needs DNS, which carries data out as well. |
| A proxy or a mirror on another machine | One more service to install, update and watch for years, and a way out that is always open. |
| Open it by hand when there is time | Then there are no updates for months. |

Reasons for the first:

- The firewall has no exception and never changes, so no failure can leave it open.
- Nothing new runs all the time. It needs ssh, a script and a timer, and a restart of either machine loses nothing.
- The machine has no login for ghcr.io. The app's host pulls the image, checks its digest and sends it.
- Root on the app's host adds little for a thief: that host has the token already, and the machine has nothing else.

How it works: `update` opens an ssh connection that is also a proxy, and only for as long as it lasts. ssh on the
app's host lets it connect to `archive.ubuntu.com` and `security.ubuntu.com`, port 80, and to nothing else. apt
checks the signatures of what it gets. The machine's clock is set on the same occasion.

Docker is Ubuntu's own package, `docker.io`. So there is one source for everything, and one command updates it.

## Why this size

The machine does one job at a time. For more at once, build a second machine.

| Limit | Value | Measured | Room |
| --- | --- | --- | --- |
| Memory of a job | 256 MiB | 49 MiB for the largest job of a lesson, 129 MiB for the largest honest program we could write before the CPU limit ended it | 5 times, and 2 times |
| Size of a program | 4 MiB | 0.4 MB for the largest of a lesson | 10 times |
| Memory of the container `jail` | 448 MiB | 335 MiB after 807 jobs. Most of it is files, which the kernel takes back | a full job, and 192 MiB beside it |
| Memory of the container `compiler` | 256 MiB | 147 MiB at most, during 30 of the largest programs that the limits allow | 1.7 times |

On 2026-12-24, on a machine of this size with KVM on a GitHub runner:

| Memory | |
| --- | --- |
| The largest, the median and the smallest of 807 jobs: every compile of 21 lessons, three times | 49 MiB, 34 MiB, 12 MiB |
| A job that is the first to read the compiler from disk. The kernel takes that part back when it needs it | 184 MiB |
| The whole machine at rest | 382 MiB of 961 MiB |
| `compiler` and `jail` at rest | 32 MiB and 188 MiB |
| `compiler` and `jail` right after those 807 jobs, with files they read | 78 MiB and 335 MiB |

The memory limit ended none of the 807 jobs. Afterwards five programs that try to use up memory, output or time
each ended at a limit, and the machine went on as before.

| From request to reply | Run | Check |
| --- | --- | --- |
| Warm: median and worst of 30 | 75 ms, 113 ms | 92 ms, 111 ms |
| Cold: nothing in memory, as after a long idle time. The Run came first and read the compiler from disk | 466 to 484 ms | 109 to 127 ms |
| The first ones after a restart. The service had compiled its test program already | 131 ms | 119 ms |

A slower disk makes the cold Run slower. At rest the machine uses 0.3 % of its core.

The other sizes went through the same. Each ran on another runner, so small differences in time say nothing:

| Machine | Run, warm | Check, warm | Run, cold | Used at rest |
| --- | --- | --- | --- | --- |
| minimal image, 1 GiB, 1 core | 97 ms | 118 ms | 879 to 945 ms | 382 MiB |
| minimal image, 1 GiB, 2 cores | 107 ms | 124 ms | 707 to 793 ms | 490 MiB |
| minimal image, 768 MiB, 1 core | 119 ms | 143 ms | 779 to 822 ms | 368 MiB |
| server image, 1 GiB, 1 core | 99 ms | 117 ms | 567 to 646 ms | 459 MiB |
| server image, 1 GiB, 2 cores | 129 ms | 146 ms | 749 to 782 ms | 532 MiB |

- **One core.** A second one makes no compile faster, as the table shows.
- **1 GiB.** 768 MiB passed everything too. But the two containers may use 704 MiB together, and
  of 768 MiB only 709 are left after the kernel. Then the system itself has nothing.
- **8 GB.** 2.3 GB are in use. An upgrade needs 0.9 GB more until the old image goes.
- **Ubuntu's minimal image.** It has the same kernel, and gets its updates from the same place. Against the server
  image it saves 1.2 GB of disk and 77 MiB of memory at rest.

[measure.sh](../tests/compile-machine/measure.sh) measures all of this, for this size or another. It needs a
computer with KVM.

## What was tried

[try.sh](../tests/compile-machine/try.sh) follows this document on a machine that nobody has used: the image and the
size of `create-vm.sh`, in QEMU, with everything out of it blocked from the first boot on. It does the steps with the same
commands. The workflow [compile-machine.yml](../.github/workflows/compile-machine.yml) runs it on GitHub, by
hand or when a pull request changes `deploy/compiler`.

On 2026-12-24 it went through every part there, with KVM, in seven minutes. The machine was installed and healthy
two and a half minutes after its first boot. Linux was 6.8.0-163.

| Part | Tried |
| --- | --- |
| Steps 1, 5 and 6, with an image by digest from a registry on the same host | yes |
| Step 4. The key from the console is trusted, and an unknown one refused | yes, without the question that ssh asks |
| A restart of the machine: healthy again with no hand on it | yes |
| Step 7 and a new token | yes, with a small stand-in for the app |
| Step 8 and the call to a monitor | yes, with the units' own files. The timer was started, and not waited for until 04:30 |
| A certificate that ends in 20 days: the check fails, the nightly run renews it | yes |
| A new CA, with a new certificate | yes |
| Upgrade, going back, and the machine again from nothing | yes |

Not tried yet, and waiting for the real machine ([#18](https://github.com/mrRedSun/umilka/issues/18)):

- steps 2 and 3: `create-vm.sh`, Proxmox's firewall, and who gets in;
- pulling from ghcr.io, because there is no published release;
- how long anything takes on your own host. The times [above](#why-this-size) are from GitHub's.
