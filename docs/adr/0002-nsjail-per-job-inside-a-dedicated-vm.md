# Compile jobs run in nsjail inside a dedicated VM

Production compile workers run in a dedicated Proxmox VM with its own kernel, no network egress, reachable only from the app host. Inside it, every compile job gets a fresh nsjail: new user, PID, mount, network, IPC and UTS namespaces, an empty tmpfs root with the toolchain bind-mounted read-only, an unprivileged uid, a seccomp allowlist, rlimits and cgroup limits for CPU, wall clock, memory, processes and output size. The job runs plain `rustc` with fixed flags: no Cargo, no crates, no build scripts, no procedural macros.

## Considered options

- gVisor: a smaller host-kernel surface, but its main benefit duplicates the VM boundary, whose kernel guards nothing else. It adds 100 to 300 ms of startup per job, an OCI bundle per job, and a slower file system for rustc's many sysroot reads.
- bubblewrap: namespaces and mounts only. rlimits, cgroups and seccomp would need extra tools around it, which is more custom code at the security boundary.
- An LXC container: shares the host kernel with everything else on the Proxmox host. Rejected by the owner.

## Consequences

- The compiler container may need `CAP_SYS_ADMIN` to create jails if rootless cgroup delegation does not work on the chosen VM image. The VM stays the outer boundary either way; the CI escape suite decides, and the result is recorded here.
- The dev host (an LXC container with Docker) cannot nest these namespaces reliably. Dev uses a Docker-only jail behind the same protocol; it reports itself as `dev`, and the app refuses it in production.
- The dev jail protects resources, not secrets: compiled code can read the jail container's files and other jobs' source, but not the service or its token, which live in another container (measured; docs/DESIGN.md lists the leaks). It is for the developer's own code only and holds a throwaway token.
- nsjail itself is still untested. The production jail must pass the probes the dev jail failed, and the list in docs/PLAN.md phase 8, before any release.
