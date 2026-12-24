# AppArmor profile of the jail container (compose.yaml). Load it before the container starts:
#
#   sudo apparmor_parser --replace deploy/compiler/apparmor.profile
#
# Docker's own profile refuses every mount, and Ubuntu refuses capabilities in a user namespace that
# no profile allows. nsjail needs both to build a jail. In exchange this profile allows no network but
# Unix sockets. On a host without AppArmor Docker ignores the option, on a host with it the container
# does not start until the profile is loaded.
abi <abi/4.0>,

include <tunables/global>

profile umilka-jail flags=(attach_disconnected, mediate_deleted) {
  include <abstractions/base>

  # nsjail: a user namespace, and in it the mounts of one job.
  userns,
  capability,
  mount,
  umount,
  pivot_root,

  # Files are decided by the read-only image, the mounts and the unprivileged user.
  file,
  network unix,
  unix,

  # Kernel settings stay out of reach, as in Docker's profile. uid_map and its like are per process.
  deny @{PROC}/sys/** wl,
  deny @{PROC}/sysrq-trigger rwklx,
  deny @{PROC}/kcore rwklx,
  deny /sys/firmware/** rwklx,
  deny /sys/kernel/security/** rwklx,

  signal (send, receive) peer=umilka-jail,
  # docker stop, and docker exec for the health check.
  signal (receive) peer=unconfined,
  signal (receive) peer=runc,
  signal (receive) peer=crun,
  ptrace (read, readby) peer=umilka-jail,
}
