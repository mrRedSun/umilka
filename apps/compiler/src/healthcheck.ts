/**
 * Container health check, for an image with no shell and no curl. With a jail's kind as its argument
 * it runs in that jail and asks the socket; without one it asks the service, which asks the jail.
 */
import { request } from "node:http"
import { jailPath } from "./jail-path.ts"

const { JAIL_SOCKET, PORT = "8080", COMPILER_TOKEN = "" } = process.env
const kind = process.argv[2]

// Docker starts this as the container's user. In the nsjail container that is root, with nothing but
// the right to become the user everything else in there already is, and to whom the socket belongs.
if (process.getuid?.() === 0) {
  process.setgroups?.([])
  process.setgid?.(65534)
  process.setuid?.(65534)
}

const target =
  kind === "dev" || kind === "nsjail"
    ? { socketPath: JAIL_SOCKET, path: jailPath(kind, "ready") }
    : { host: "127.0.0.1", port: PORT, path: "/v1/health", headers: { authorization: `Bearer ${COMPILER_TOKEN}` } }

/** Longer than a jail's self test may take (self-test.ts), and shorter than the `timeout` in the compose files. */
const timeout = 12_000

request({ ...target, timeout }, (response) => {
  process.exit(response.statusCode !== undefined && response.statusCode < 300 ? 0 : 1)
})
  .on("timeout", () => process.exit(1))
  .on("error", () => process.exit(1))
  .end()
