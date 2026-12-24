/** The TLS ends of these tests: a private CA with one certificate, and a proxy that speaks https for others. */
import { execFileSync } from "node:child_process"
import { chmodSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { createServer } from "node:https"
import { join } from "node:path"

/** Names nobody can own (RFC 6761). */
export const names = {
  app: "app.test",
  issuer: "issuer.test",
  compiler: "compiler.test",
  devCompiler: "dev-compiler.test",
} as const

/** ca.pem, cert.pem and key.pem, for `names`. For one run of the tests, so anybody may read the key. */
export const makeCertificates = (directory: string): void => {
  const openssl = (...args: ReadonlyArray<string>) =>
    execFileSync("openssl", [...args], { cwd: directory, stdio: ["ignore", "ignore", "pipe"] })
  const newKey = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"]
  writeFileSync(
    join(directory, "names"),
    `subjectAltName=${Object.values(names)
      .map((name) => `DNS:${name}`)
      .join(",")}`,
  )
  openssl(..."req -x509 -days 2 -subj /CN=test-ca -keyout ca.key -out ca.pem".split(" "), ...newKey)
  openssl(..."req -new -subj /CN=test -keyout key.pem -out cert.csr".split(" "), ...newKey)
  openssl(
    ..."x509 -req -days 2 -in cert.csr -CA ca.pem -CAkey ca.key -CAcreateserial -extfile names -out cert.pem".split(
      " ",
    ),
  )
  for (const file of ["ca.pem", "cert.pem", "key.pem"]) chmodSync(join(directory, file), 0o644)
}

/** Sends each request on to the http address of the name it is for, as a reverse proxy does. */
export const makeProxy = (
  tls: { readonly cert: Buffer; readonly key: Buffer },
  targetOf: (name: string) => URL | undefined,
  headers: Readonly<Record<string, string>> = {},
) =>
  createServer(tls, (incoming, outgoing) => {
    const target = targetOf((incoming.headers.host ?? "").replace(/:\d+$/, ""))
    if (target === undefined) return outgoing.writeHead(421).end()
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
