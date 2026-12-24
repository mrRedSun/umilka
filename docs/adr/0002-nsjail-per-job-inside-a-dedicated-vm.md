# Compile jobs run in nsjail inside a dedicated VM

Production compile workers run in a dedicated Proxmox VM with its own kernel, no network egress, reachable only from the app host. Inside it, every compile job gets a fresh nsjail: new user, PID, mount, network, IPC, UTS and cgroup namespaces, an empty tmpfs root with the toolchain bind-mounted read-only, an unprivileged uid, a seccomp allowlist, rlimits and cgroup limits for CPU, wall clock, memory, processes and output size. The job runs plain `rustc` with fixed flags: no Cargo, no crates, no build scripts, no procedural macros.

## Considered options

- gVisor: a smaller host-kernel surface, but its main benefit duplicates the VM boundary, whose kernel guards nothing else. It adds 100 to 300 ms of startup per job, an OCI bundle per job, and a slower file system for rustc's many sysroot reads.
- bubblewrap: namespaces and mounts only. rlimits, cgroups and seccomp would need extra tools around it, which is more custom code at the security boundary.
- An LXC container: shares the host kernel with everything else on the Proxmox host. Rejected by the owner.

## How it runs

Two containers from one image, as in dev. `compiler` holds the token and the key of its certificate and answers https. `jail` has no network and no secret, and starts one nsjail per job. They share a tmpfs with a Unix socket, nothing else. `apps/compiler/jail/rustc.cfg` and `rustc.policy` are the configuration, `deploy/compiler/` the containers.

- **`CAP_SYS_ADMIN` is not needed.** Neither is a privileged container or the Docker socket. The CI escape suite passes without them on Ubuntu 24.04 (kernel 7.0, Docker 28.0.4, AppArmor on), and so does a Docker host without AppArmor. nsjail gets its rights from a user namespace of its own.
- **What the jail container needs instead.** Docker 28 or later with `writable-cgroups=true`, cgroup v2, unprivileged user namespaces, a seccomp profile that adds `clone`, `mount`, `pivot_root`, `sethostname` and `umount2` to Docker's default, and on a host with AppArmor the profile `umilka-jail`. The added calls make the VM's kernel easier to reach from that container. In exchange its profile allows Unix sockets only, and a job gets a much shorter list of calls.
- **Four capabilities for a moment.** Docker gives a container's cgroup to root and has no option for another owner. `jail-init` starts as root with CHOWN, SETGID, SETUID and SETPCAP, hands `/sys/fs/cgroup/jail` to uid 65534, empties the bounding set and becomes that user before it starts anything. No process that handles a job has a capability.
- **We make the cgroups, not nsjail.** nsjail enforces a cgroup limit but does not report which one ended a job. The service needs the kind, and it needs one call that ends every process of a job (`cgroup.kill`).
- **The jail proves itself or does not start.** Before its socket opens, and at every health check, it starts a probe where the compiler would be, reads from outside what the kernel says about it, makes one forbidden system call, and compiles a program. A missing wall is named in the log and nothing starts. The jail's kind is part of every socket path, so a service that wants nsjail gets no answer from a dev jail.
- **nsjail is pinned to commit `d86985bdfbf28669d56418ca09d99d994df70885`** (2026-12-09), not to release 3.6 (2026-03-18). The commits between them make nsjail stop where it used to continue after a failed step.

nsjail adds about 30 ms per job. Measured with `pnpm jail:cost`, from request to reply: the Fibonacci solution, 40 rounds in each jail in turn, median and worst.

| Machine | Build | dev jail | nsjail | nsjail adds |
| --- | --- | --- | --- | --- |
| 16 CPUs, AMD Ryzen 7 5700G | program | 102 ms, 135 ms | 134 ms, 177 ms | 32 ms |
| | tests | 121 ms, 307 ms | 150 ms, 267 ms | 29 ms |
| CI runner, 2 CPUs, AMD EPYC 9V74 | program | 118 ms, 224 ms | 149 ms, 325 ms | 31 ms |
| | tests | 100 ms, 185 ms | 123 ms, 212 ms | 23 ms |

## One job at a time on a small VM

A worker does one job at a time, and its VM has one core, 1 GiB of memory and 8 GB of disk. A job gets 256 MiB of memory and 4 MiB per file. The first guess was 768 MiB and 16 MiB per job, two jobs, and a VM with 4 cores and 4 GiB. The measurements say that this was far too much: the largest job of a lesson uses 49 MiB, and a second core makes no compile faster. [COMPILE-MACHINE.md](../COMPILE-MACHINE.md#why-this-size) has the numbers.

- More jobs at once need more VMs, not a larger one. Each VM is then the same, and a job never shares its kernel with another job that runs.
- The output limit decides how much memory the two containers need, because both hold a finished program several times over. With 16 MiB per program and 256 MiB for the service, one large program ended the service.
- A program that needs more than 256 MiB to compile gets the answer `memory`. No lesson comes near that. A new toolchain can change it, so measure again with `tests/compile-machine/measure.sh` before an upgrade of Rust.

## Consequences

- The VM stays the outer boundary. The jail is tested on CI runners, not on the VM's image yet: the runbook repeats the suite's probes there (docs/PLAN.md, "To test on a real VM").
- `max_cpus: 2` in `rustc.cfg` also bounds a job's processes, because rust-lld starts a thread per CPU. A new toolchain can need another system call. The self test then refuses to start, and the escape suite fails.
- Dev keeps its Docker-only jail behind the same protocol: `pnpm dev:stack` then needs no host settings. It reports itself as `dev`, and the app refuses it in production.
- The dev jail protects resources, not secrets: compiled code can read the jail container's files and other jobs' source, but not the service or its token, which live in another container (measured; docs/DESIGN.md lists the leaks). It is for the developer's own code only and holds a throwaway token.
