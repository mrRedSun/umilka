/**
 * Runs in a container next to the app (setup.ts): what the app reaches over https in production. That
 * is the identity provider, and the TLS in front of each compile service.
 */
import { readFileSync } from "node:fs"
import { startIssuer } from "../../packages/infra/test/issuer.ts"
import { makeProxy, names } from "./tls.ts"

const issuer = 8000
await startIssuer(issuer, `https://${names.issuer}`)

const targets: Readonly<Record<string, string>> = {
  [names.issuer]: `http://127.0.0.1:${issuer}`,
  [names.compiler]: `http://${process.env.COMPILER}:8080`,
  [names.devCompiler]: `http://${process.env.DEV_COMPILER}:8080`,
}
const tls = { cert: readFileSync("/tls/cert.pem"), key: readFileSync("/tls/key.pem") }
makeProxy(tls, (name) => (targets[name] === undefined ? undefined : new URL(targets[name]))).listen(443)
process.once("SIGTERM", () => process.exit(0))
