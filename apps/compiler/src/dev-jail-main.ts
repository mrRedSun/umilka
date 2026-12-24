/**
 * The dev jail's process: runs as the compile user in a container with no network, no secrets and
 * a read-only root, and compiles what the service hands it over the socket.
 */
import { Effect } from "effect"
import { devJobHost } from "./dev-host.ts"
import { runService } from "./http.ts"
import { serveJail } from "./jail-host.ts"

runService(serveJail("dev", devJobHost("/job"), Effect.void))
