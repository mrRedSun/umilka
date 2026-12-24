# One machine uses the same worker behind a Unix socket

Somebody with a single server can run the app and one compile worker on it, without a VM. The worker is the one of [ADR 0002](0002-nsjail-per-job-inside-a-dedicated-vm.md), nsjail and every wall of its containers included. Only the VM around it is missing. A worker in a VM stays the way we recommend, and nothing changes for it.

## How it runs

- **The app reaches the worker through a Unix socket.** `COMPILER_URL` is `unix:/run/compiler/compiler.sock`. The socket is in a small volume that the app mounts read-only. The app and the service share nothing else.
- **Neither container of the worker has a network.** Somebody who gets out of a jail, or even into the service, has no way to the app's port, to this machine or to the internet. The app's data and settings are in a container that they share nothing with.
- **There is no token and no certificate.** They answer who may ask and who answers, on a wire that others may reach. Here the file system answers both: the socket's directory belongs to user 10001 with mode 0700, and only the app and the service have it. The jail does not. The service has either a port or a socket (`COMPILER_SOCKET`), never both, and refuses a token or a certificate with a socket. So it cannot be open on a network by mistake.
- **The address is the switch.** A socket cannot lead to another machine. In production every other address still has to be https with the pinned CA and the token. There is no setting such as "allow http" that somebody with workers in VMs could turn on.
- **There is no copy of the worker's definition.** `deploy/app/one-machine.yaml` is merged over `deploy/app/compose.yaml` and `deploy/compiler/compose.yaml` and says only what is different. A change to the hardening counts for both. `tests/deploy/one-machine.test.ts` compares the running containers with those of a worker on its own.

## What is given up

The kernel of the machine is the only thing between a jail and the app. In a VM, somebody who breaks the kernel from inside a jail has a machine with nothing on it and no way out. Here they have the app's database, its secrets and everything else on the server. The jail's container may also make the calls that build namespaces, so more of that kernel is in reach than from an ordinary container. That is fine for people you know, and not for strangers. [OPERATIONS.md](../OPERATIONS.md#everything-on-one-machine) says so, and the app says it in its log at every start.

## Considered options

- **An internal Docker network, without a way out.** Both containers would be on it, so the worker could connect to the app's port and to this machine at the network's gateway. It would also need http or certificates, and an exception for http that depends on a name or an address.
- **A token in both containers.** It would protect the socket from somebody who can open it, and those are the app, the service and root. Compose cannot give a secret from `.env` to a container with a read-only root, so there would be one more file to make.
- **A setting beside the address, such as `COMPILER_SAME_MACHINE=true`.** It could be combined with an address of another machine, and that combination would then need a rule.
- **`extends` in a compose file for one machine.** It needs every volume and every changed path a second time. Merging needs neither.
- **The compiler in the app's container or process.** What is compiled must not share a container with the app's secrets.

## Consequences

- The operator loads the AppArmor profile once by hand. A container that could do it would need rights over the whole machine.
- Compiling and the app share the processor. The jail gets a smaller share when both want it.
- An app can use a socket and workers elsewhere at the same time, because each address stands for itself. The compose files do not set that up.
