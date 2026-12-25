/** The identity provider of one-machine.sh, with https in front: node issuer.ts <address> <directory with cert.pem and key.pem> */
import { readFileSync } from "node:fs"
import { startIssuer } from "../../packages/infra/test/issuer.ts"
import { makeProxy } from "../deploy/tls.ts"

const [address = "", directory = ""] = process.argv.slice(2)
await startIssuer(8000, address)
const read = (name: string) => readFileSync(`${directory}/${name}`)
makeProxy({ cert: read("cert.pem"), key: read("key.pem") }, () => new URL("http://127.0.0.1:8000")).listen(
  Number(new URL(address).port),
)
process.once("SIGTERM", () => process.exit(0))
