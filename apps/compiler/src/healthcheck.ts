/**
 * Container health check, for an image with no shell and no curl. With a jail's kind as its argument
 * it runs in that jail and asks the socket; without one it asks the service, which asks the jail.
 */
import { readFileSync } from "node:fs"
import { request } from "node:http"
import { request as requestTls } from "node:https"
import { jailPath } from "./jail-path.ts"

const {
  JAIL_SOCKET,
  COMPILER_SOCKET,
  PORT = "8080",
  COMPILER_TOKEN = "",
  COMPILER_TOKEN_FILE,
  TLS_CERT_FILE,
} = process.env
const kind = process.argv[2]

/** Longer than a jail's self test may take (self-test.ts), and shorter than the `timeout` in the compose files. */
const timeout = 12_000

const ask = () => {
  if (kind === "dev" || kind === "nsjail") {
    // Docker starts this as the container's user. In the nsjail container that is root, with nothing but
    // the right to become the user everything else in there already is, and to whom the socket belongs.
    if (process.getuid?.() === 0) {
      process.setgroups?.([])
      process.setgid?.(65534)
      process.setuid?.(65534)
    }
    return request({ socketPath: JAIL_SOCKET, path: jailPath(kind, "ready"), timeout })
  }
  if (COMPILER_SOCKET) return request({ socketPath: COMPILER_SOCKET, path: "/v1/health", timeout })
  const token = COMPILER_TOKEN_FILE ? readFileSync(COMPILER_TOKEN_FILE, "utf8").trim() : COMPILER_TOKEN
  const headers = { authorization: `Bearer ${token}` }
  const service = { host: "127.0.0.1", port: PORT, path: "/v1/health", headers, timeout }
  if (!TLS_CERT_FILE) return request(service)
  // Only the certificate this container was given counts, whoever signed it and whatever its name is. One
  // that has expired fails here too: the app refuses it as well.
  const trust = { ca: readFileSync(TLS_CERT_FILE), allowPartialTrustChain: true, checkServerIdentity: () => undefined }
  return requestTls({ ...service, ...trust })
}

ask()
  .on("response", ({ statusCode }) => process.exit(statusCode !== undefined && statusCode < 300 ? 0 : 1))
  .on("timeout", () => process.exit(1))
  .on("error", (error) => {
    // Docker keeps this next to the container's state. The code alone, such as CERT_HAS_EXPIRED.
    process.stderr.write(`${"code" in error ? error.code : "failed"}\n`)
    process.exit(1)
  })
  .end()
