/**
 * Container health check, for an image with no shell and no curl. With JAIL set it asks the
 * service, which asks the jail; without it, it is running in the jail and asks the socket.
 */
import { request } from "node:http"

const { JAIL, JAIL_SOCKET, PORT = "8080", COMPILER_TOKEN = "" } = process.env
const target =
  JAIL === undefined
    ? { socketPath: JAIL_SOCKET, path: "/ready" }
    : { host: "127.0.0.1", port: PORT, path: "/v1/health", headers: { authorization: `Bearer ${COMPILER_TOKEN}` } }

request({ ...target, timeout: 3_000 }, (response) => {
  process.exit(response.statusCode !== undefined && response.statusCode < 300 ? 0 : 1)
})
  .on("timeout", () => process.exit(1))
  .on("error", () => process.exit(1))
  .end()
