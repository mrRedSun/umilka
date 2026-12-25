/**
 * https in front of the app, for WebKit: it takes no `Secure` cookie over http, on this machine either, and
 * the session cookie is one. The app is as it is everywhere else; the certificate is made for the run.
 */
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { request } from "node:http"
import { createServer } from "node:https"
import { tmpdir } from "node:os"
import { join } from "node:path"

const certificate = () => {
  const dir = mkdtempSync(join(tmpdir(), "umilka-e2e-tls-"))
  const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")]
  try {
    execFileSync(
      "openssl",
      [
        ...["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1"],
        ...["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", key, "-out", cert],
      ],
      { stdio: "pipe", timeout: 10_000 },
    )
    return { key: readFileSync(key), cert: readFileSync(cert) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Passes every request on to `port` as it came, with its `Host`, and the answer back as it comes. */
export const httpsInFront = async (port: number) => {
  const server = createServer(certificate(), (asked, answer) => {
    const { url: path, method, headers } = asked
    const sent = request({ host: "127.0.0.1", port, path, method, headers }, (got) => {
      answer.writeHead(got.statusCode ?? 502, got.headers)
      got.on("error", () => answer.destroy()).pipe(answer)
    })
    // An app that is restarting answers nothing, and the browser sees what it would without this.
    sent.on("error", () => answer.destroy())
    // A request the browser gives up is given up at the app too: a compile stops with it.
    answer.on("close", () => sent.destroy())
    asked.pipe(sent)
  })
  await new Promise<void>((resolve, reject) => server.on("error", reject).listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (typeof address !== "object" || address === null) throw new Error("no port")
  return {
    origin: `https://localhost:${address.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}
