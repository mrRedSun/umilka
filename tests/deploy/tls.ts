/**
 * TLS in front of what does not speak it itself: the app, the identity provider and the dev jail's service.
 * The compile service of production does, with a certificate of a CA of its own (tests/support/sandbox.ts).
 */
import { execFileSync } from "node:child_process"
import { chmodSync } from "node:fs"
import { request } from "node:http"
import { createServer } from "node:https"
import { join } from "node:path"

/** Names nobody can own (RFC 6761). */
export const names = {
  app: "app.test",
  issuer: "issuer.test",
  compiler: "compiler.test",
  secondCompiler: "second-compiler.test",
  devCompiler: "dev-compiler.test",
} as const

/** ca.pem, cert.pem and key.pem, for `names`. For one run of the tests, so anybody may read the key. */
export const makeCertificates = (directory: string): void => {
  const script = join(import.meta.dirname, "../../deploy/compiler/certificates.sh")
  const { compiler: _, secondCompiler: __, ...proxied } = names
  execFileSync(script, ["ca", directory], { stdio: "pipe" })
  execFileSync(script, ["certificate", directory, directory, ...Object.values(proxied)], { stdio: "pipe" })
  chmodSync(join(directory, "key.pem"), 0o644)
}

/** Sends each request on to the http address of the name it is for, as a reverse proxy does. */
export const makeProxy = (
  tls: { readonly cert: Buffer; readonly key: Buffer },
  targetOf: (name: string) => URL | undefined,
  headers: Readonly<Record<string, string>> = {},
) =>
  createServer(tls, (incoming, outgoing) => {
    const target = targetOf((incoming.headers.host ?? "").replace(/:\d+$/, ""))
    if (target === undefined) {
      outgoing.writeHead(421).end()
      return
    }
    const onward = request(
      { host: target.hostname, port: target.port, method: incoming.method, path: incoming.url },
      (answer) => {
        outgoing.writeHead(answer.statusCode ?? 502, answer.headers)
        answer.pipe(outgoing)
      },
    )
    for (const [name, value] of Object.entries({ ...incoming.headers, ...headers })) onward.setHeader(name, value ?? "")
    onward.on("error", () => (outgoing.headersSent ? outgoing.destroy() : outgoing.writeHead(502).end()))
    incoming.pipe(onward)
  })
