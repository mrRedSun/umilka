# The compile machines

How to look after the VMs that compile learners' programs. [DEPLOY.md](DEPLOY.md#5b-the-compiler-in-small-vms) sets
them up, and [ADR 0002](adr/0002-nsjail-per-job-inside-a-dedicated-vm.md) says why they are machines of their own.
[OPERATIONS.md](OPERATIONS.md) is the same kind of document for the app. The app calls a compile machine a "compile
worker".

You do nearly everything on **the app's host**, as root, in the directory `/opt/umilka-compiler`. It has all
settings, keys and secrets. A machine holds copies of what it needs and nothing else, so you never repair it: you
[build it again](#build-it-again-from-nothing).

`MACHINES` in `.env` lists the addresses of all machines. They share the token, the CA and every setting, and each
has a certificate of its own. These commands take one machine after the other, so with two of them compiling goes on:

| `./compile-machine.sh` | What it does |
| --- | --- |
| `update` | installs Ubuntu's updates and Docker, and restarts the machine if they need that |
| `apply` | makes the machine run what this directory says, then does `check` |
| `check` | asks for its health, shows the last day of its certificate, and looks for a way out of it. It changes nothing |
| `app` | writes the addresses, the token and the CA into the app's settings, and starts the app again |

With an address behind it, a command of the first three takes that machine alone: `./compile-machine.sh apply 192.0.2.21`.

Nothing gets out of a machine, and only the app's host gets in. Its updates and images come over ssh from
the app's host. [Below](#how-updates-and-images-get-in) is why.

Addresses here are placeholders: `192.0.2.10` is the app's host, and `192.0.2.20` and `192.0.2.21` are compile
machines. The numbers of their VMs on Proxmox are 120 and 121.

## What happens every night

At about 04:30 the app's host runs `compile-machine.sh nightly`. For one machine after the other:

1. If the certificate ends within 30 days, it makes a new one and restarts the service.
2. It installs Ubuntu's updates, and restarts the machine if they need that.
3. It does `check`.

A restart takes a minute or two. With one machine, a learner who compiles in that time is told that the compiler
does not answer. With two, the other one takes the job. When something fails on one machine, the others still get
their turn, and the last line names the one that failed.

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
./compile-machine.sh ssh 192.0.2.20 docker ps                                          # healthy or not
./compile-machine.sh ssh 192.0.2.20 docker logs --tail 50 umilka-compiler-jail-1       # the jail: a missing wall has a name here
./compile-machine.sh ssh 192.0.2.20 docker logs --tail 50 umilka-compiler-compiler-1   # the service
./compile-machine.sh ssh 192.0.2.20                                                    # a shell. Leave with exit
```

This is the administrator's only way in. The machine has no password, so Proxmox's console shows it start and
lets nobody in. When ssh does not work any more, build the machine again.

What you change by hand on the machine is gone after the next `apply`. Change it here.

## A new token

When somebody may have seen it, or when a person with access leaves:

```sh
./compile-machine.sh token
```

It makes a token and gives it to the last machine in `MACHINES`, then to the app, then to the other machines. The
app restarts, so the site is away for a few seconds. Lessons and what learners wrote stay.

- **With two machines** there is always one that takes the token the app has. A program that is being compiled on a
  machine at the moment when it restarts goes to the other one.
- **With one,** the app and the machine have different tokens for some seconds. A learner who presses Run then is
  told that the compiler does not answer.

If it stops half way, run it again: only then do all have the same one. When it stops because a machine is off,
[take that one away](#take-one-away) first.

An app in another directory: set `APP_DIRECTORY` in `.env` first.

## A new certificate

It renews itself. To do it now, for example because somebody may have seen its key:

```sh
rm secrets/192.0.2.20/cert.pem
./compile-machine.sh apply 192.0.2.20
```

The check at the end shows the new `notAfter`. The app needs no change.

### A new CA

After ten years, or when somebody may have seen `ca/ca.key`. Compiling fails from the second command to the last:

```sh
rm -r ca secrets/*/cert.pem
./compile-machine.sh keys
./compile-machine.sh apply
./compile-machine.sh app
```

## Take one away

[DEPLOY.md](DEPLOY.md#add-a-second-compile-machine) says how to add one. To take away `192.0.2.21`, whether it still
runs or not:

1. Take its address out of `MACHINES` in `.env`, and tell the app. It is away for a few seconds.

   ```sh
   sed -i '/^MACHINES=/s/,192.0.2.21//' .env
   grep MACHINES .env
   ./compile-machine.sh app
   ```

   To take away the first one in the list, use an editor.
2. Delete its key and its certificate here:

   ```sh
   rm -r secrets/192.0.2.21
   ssh-keygen -R 192.0.2.21 -f ssh/known_hosts
   ```

3. Delete the VM on the Proxmox host, as under [Build it again](#build-it-again-from-nothing). Its token is the one
   that the others still use, so do not only switch it off.

## Upgrade

Upgrade the compile machines first, then the app.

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
   cd /opt/umilka-source && git fetch --tags && git checkout v0.4.0
   cd deploy/compiler
   cp compile-machine.sh certificates.sh compose.yaml seccomp.json apparmor.profile /opt/umilka-compiler/
   cd /opt/umilka-compiler
   ```

   Compare `.env.example` with your `.env`, and take over what is new. Coming from 0.2.0, change the name
   `MACHINE` to `MACHINES`, and delete `secrets/cert.pem` and `secrets/key.pem`: each machine has a directory of its own
   there now, and `apply` makes a new certificate.

3. Change `COMPILER_IMAGE` in `.env` to the line in the release notes. If you build the images yourself, build them
   again as in [DEPLOY.md](DEPLOY.md#2-the-files-and-the-images), and take the new name. Then:

   ```sh
   ./compile-machine.sh apply
   ```

It upgrades one machine after the other, and stops at the first that is not healthy afterwards. A job on a machine
that restarts goes to another machine if there is one.

## Go back

Set `COMPILER_IMAGE` in `.env` to the image you wrote down. If you changed files, put the old ones back. Then:

```sh
cp previous/* .                  # only if you changed files
./compile-machine.sh apply
```

It ends with the check. The machines keep no data, so nothing is lost.

## Build it again from nothing

When it is broken, when somebody may have broken into it, or before Ubuntu 24.04 gets no more updates in 2029.
The token, the CA, the app and the other machines stay as they are.

1. On the Proxmox host. *Not tried yet.* These commands delete the machine. Look at its name first:

   ```sh
   qm config 120 | grep name        # umilka-compiler
   qm stop 120
   qm destroy 120
   rm -f /etc/pve/firewall/120.fw
   ```

   Then make [the VM](DEPLOY.md#the-vm) as the first time, with the same number and address.
2. On the app's host, forget the old machine's key, and set up the new one. The answer to the question is the
   `SHA256:...` from its console:

   ```sh
   cd /opt/umilka-compiler
   ssh-keygen -R 192.0.2.20 -f ssh/known_hosts
   ./compile-machine.sh ssh 192.0.2.20 uptime
   ./compile-machine.sh update 192.0.2.20
   ./compile-machine.sh apply 192.0.2.20
   ```

After a break-in, also make a [new token](#a-new-token) and a [new certificate](#a-new-certificate).

**When the app's host is lost**, put your copy of `/opt/umilka-compiler` on the new one. If its address changed,
change it in `/etc/pve/firewall/120.fw`, and for every other machine. Without a copy, follow
[DEPLOY.md](DEPLOY.md#5b-the-compiler-in-small-vms) again and build the machines again: they take no other key.

## The firewall

`create-vm.sh` writes this to `/etc/pve/firewall/120.fw` before the VM exists. Proxmox reads it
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

The machine does one job at a time. For more at once, [build a second one](DEPLOY.md#add-a-second-compile-machine).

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

Two trials take their commands out of [DEPLOY.md](DEPLOY.md) and run them on machines that nobody has used. The workflow
[compile-machine.yml](../.github/workflows/compile-machine.yml) runs both on GitHub, by hand or when a pull request
changes the guide or `deploy/`.

- [one-machine.sh](../tests/guide/one-machine.sh) follows the guide for everything on one machine, from the first
  command to a finished lesson, a backup and a restart.
- [try.sh](../tests/compile-machine/try.sh) follows it for VMs, and then this document. QEMU stands in for Proxmox: it starts the image
  and the size of `create-vm.sh`, with everything out of the machines blocked from the first boot on.

**On 2026-12-24** both went well from beginning to end, with Ubuntu 24.04.5, Docker 29.1.3 and Compose 2.40.3. The times
are from GitHub's runners. Yours depend on your server and its way to the internet.

| Everything on one machine: 4 cores, 4 GB, 20 GB | |
| --- | --- |
| Docker | 16 s |
| both images, built on the server | 1 minute |
| from the first command to the end, with a lesson, a backup and a restart | under 3 minutes |
| disk in use at the end | 7.5 GB, 1.6 GB of it before the first command |

| The compiler in VMs: 1 core, 1 GiB, 8 GB each | |
| --- | --- |
| the first VM, from its first boot to the running app | 2.5 minutes |
| a second one | 2 minutes |
| a restart of a VM, until it compiles again | 22 s |
| a new token with two VMs | 14 s. Asked about once a second, one VM always took the token the app had |
| with one VM off | the nightly run looked after the other one, and named the one that was off |
| also | a certificate that ends soon, a new CA, an upgrade, going back, one VM built again, one VM less |

An earlier run on that day began on one machine and then moved the compiler into a VM, as the guide says. The data stayed,
and nothing of the old compiler was left.

What stood in for the real thing: the repository came from the checkout, the identity provider was a small one of the
tests, and [Pebble](https://github.com/letsencrypt/pebble) gave the certificate for the site in the place of Let's Encrypt.

**On a real host** with Proxmox VE 9.3, also on 2026-12-24, with release 0.2.0. The app's host had Debian 13 and
Docker 29.

| | |
| --- | --- |
| `create-vm.sh` | under 2 minutes, and the VM booted in 20 s. The fingerprint from its console was right |
| `update` | 60 s, with a restart |
| `apply` | 24 s, with the image on its way over ssh |
| after `qm start` | 22 s until it compiles again. The app gave it jobs again by itself |
| memory in use, after 66 compiles, all the bombs below among them | 399 MiB of 961 |
| two learners at the same moment | the second one waited 0.14 s. Both had their answer in less than half a second |

- **The firewall.** Port 8787 answered the app's host. The Proxmox host and three other machines on the same network
  got no answer. Out of the VM nothing worked: no address on the internet or on the network, no DNS, no IPv6.
- **Programs that try to read** `/etc/passwd`, `/proc/1/environ`, the token, `/dev/zero` and 11 other files, each in three
  ways, were told that there is no such file. The compiler's environment was empty.
- **Programs that try to use up the machine**, the nine of `tests/sandbox/probes`: memory ran out for four of them after 1.4 s
  at most, output for two, CPU time for one after 10.2 s. The compiler itself refused the other two. The next program compiled
  each time, and no container restarted.

Not tried yet:

- turning on the firewall of Proxmox's datacenter. It was on already;
- deleting a VM with `qm destroy`;
- pulling from ghcr.io with a token. The images came from the files of the release's workflow, with the same digests.
