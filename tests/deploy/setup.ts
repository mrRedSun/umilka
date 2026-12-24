/**
 * Once per run: the images, a compile service with each jail, and what the app reaches over https. The
 * app itself is each test file's own (stack.ts).
 */
import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { TestProject } from "vitest/node"
import { buildImage, docker, type Sandbox, startSandbox } from "../support/sandbox.ts"
import { makeCertificates, names } from "./tls.ts"

const root = join(import.meta.dirname, "../..")

export interface Surroundings {
  /** `next` is the same code with one more migration. */
  readonly images: { readonly app: string; readonly next: string }
  /** The directory with ca.pem, cert.pem and key.pem. */
  readonly tls: string
  /** The Docker network on which the app finds the others by name. */
  readonly network: string
  readonly tokens: { readonly nsjail: string; readonly dev: string }
  /** Host and port at which this machine reaches the identity provider. */
  readonly issuer: string
}
declare module "vitest" {
  export interface ProvidedContext {
    readonly surroundings: Surroundings
  }
}

const buildApp = (context: string, tag: string) =>
  docker(["build", "--quiet", "--file", join(context, "apps/web/Dockerfile"), "--tag", tag, context])

/** From a copy of this checkout, with packages/infra/test/next-migration.ts in the list of migrations. */
const buildNext = async (context: string, tag: string) => {
  const list = ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]
  for (const file of execFileSync("git", list, { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean)) {
    mkdirSync(dirname(join(context, file)), { recursive: true })
    cpSync(join(root, file), join(context, file))
  }
  const infra = join(context, "packages/infra/src")
  cpSync(join(root, "packages/infra/test/next-migration.ts"), join(infra, "migrations/9999_next.ts"))
  const sql = readFileSync(join(infra, "sql.ts"), "utf8")
  const start = "export const migrations = {"
  if (!sql.includes(start)) throw new Error("the list of migrations is not where setup.ts looks for it")
  const longer = `import next from "./migrations/9999_next.ts"\n${start} "9999_next": next,`
  writeFileSync(join(infra, "sql.ts"), sql.replace(start, longer))
  await buildApp(context, tag)
}

/** One container that is the identity provider and the TLS in front of both compile services. */
const startNeighbours = async (
  name: string,
  { image, tls, network }: { readonly image: string; readonly tls: string; readonly network: string },
  compilers: { readonly nsjail: Sandbox; readonly dev: Sandbox },
) => {
  const container = ({ project }: Sandbox) => `${project}-compiler-1`
  const code = ["tests/deploy/neighbours.ts", "tests/deploy/tls.ts", "packages/infra/test/issuer.ts"]
  await docker([
    ...["create", "--name", name, "--read-only", "--cap-drop", "ALL", "--publish", "127.0.0.1:0:443"],
    ...[
      "--network",
      network,
      ...[names.issuer, names.compiler, names.devCompiler].flatMap((alias) => ["--network-alias", alias]),
    ],
    ...["--env", `COMPILER=${container(compilers.nsjail)}`, "--env", `DEV_COMPILER=${container(compilers.dev)}`],
    ...["--volume", `${tls}:/tls:ro`, ...code.flatMap((file) => ["--volume", `${join(root, file)}:/repo/${file}:ro`])],
    ...["--entrypoint", "/nodejs/bin/node", image, "/repo/tests/deploy/neighbours.ts"],
  ])
  for (const sandbox of Object.values(compilers)) {
    const networks = [
      "inspect",
      container(sandbox),
      "--format",
      "{{range $name, $_ := .NetworkSettings.Networks}}{{$name}}{{end}}",
    ]
    await docker(["network", "connect", await docker(networks), name])
  }
  await docker(["start", name])
  return docker(["port", name, "443"])
}

export default async ({ provide }: TestProject) => {
  const id = `umilka-deploy-test-${randomBytes(4).toString("hex")}`
  const work = mkdtempSync(join(tmpdir(), `${id}-`))
  const [tls, copy] = [join(work, "tls"), join(work, "next")]
  for (const directory of [tls, copy]) mkdirSync(directory)
  const images = { app: `${id}:this`, next: `${id}:next` }
  const sandboxes: Array<Sandbox> = []
  const stop = async () => {
    // Whatever was made, in the order that lets the next one go.
    await docker(["rm", "--force", id]).catch(() => undefined)
    await Promise.all(sandboxes.map((sandbox) => sandbox.stop()))
    await docker(["network", "rm", id]).catch(() => undefined)
    await docker(["rmi", "--force", ...Object.values(images)]).catch(() => undefined)
    rmSync(work, { recursive: true, force: true })
  }
  const start = async (kind: "nsjail" | "dev") => {
    const sandbox = await startSandbox(kind)
    sandboxes.push(sandbox)
    return sandbox
  }
  try {
    makeCertificates(tls)
    const compilers = buildImage().then(() => Promise.all([start("nsjail"), start("dev")]))
    // The second build finds the first one's installed packages in Docker's cache.
    const built = buildApp(root, images.app).then(() => buildNext(copy, images.next))
    const [[nsjail, dev]] = await Promise.all([compilers, built])
    await docker(["network", "create", id])
    const issuer = await startNeighbours(id, { image: images.app, tls, network: id }, { nsjail, dev })
    provide("surroundings", {
      ...{ images, tls, network: id, issuer },
      tokens: { nsjail: nsjail.token, dev: dev.token },
    })
    return stop
  } catch (cause) {
    await stop()
    throw cause
  }
}
