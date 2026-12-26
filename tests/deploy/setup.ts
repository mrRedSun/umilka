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
import { loadChangelog } from "../../apps/web/scripts/changelog-file.ts"
import { docker, type Sandbox, startSandbox } from "../support/sandbox.ts"
import { makeCertificates, names } from "./tls.ts"

const root = join(import.meta.dirname, "../..")

export interface Surroundings {
  /** `next` is the same code with one more migration. */
  readonly images: { readonly app: string; readonly next: string; readonly compiler: string }
  /** The directory with ca.pem, cert.pem and key.pem, for all but the nsjail compile service. */
  readonly tls: string
  /** The nsjail compile service: its compose project, and the directory that is installed in. */
  readonly compiler: { readonly project: string; readonly directory: string }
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

/** Finished images, such as those about to be published. The tests then take them as they are. */
const { TEST_APP_IMAGE, TEST_COMPILER_IMAGE } = process.env

/** What the images are told that they are. A version of the changelog, so that the app can mark it. */
const VERSION = loadChangelog().versions[0]?.version ?? ""

/** As CI builds them for a release, from the checkout in `directory`. */
export const bake = async (directory: string, images: Readonly<Record<string, string>>) => {
  const names = Object.entries(images).flatMap(([target, tag]) => ["--set", `${target}.tags=${tag}`])
  const file = ["--file", join(directory, "docker-bake.hcl")]
  const contexts = ["--set", `*.context=${directory}`]
  // Bake asks before it reads outside the directory it was started in.
  const allowed = `--allow=fs.read=${directory}`
  await docker(["buildx", "bake", allowed, ...file, ...contexts, ...names, "--load", ...Object.keys(images)], {
    VERSION,
  })
}

/** From a copy of this checkout, with packages/infra/test/next-migration.ts in the list of migrations. */
const buildNext = async (context: string, tag: string) => {
  const list = ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]
  for (const file of execFileSync("git", list, { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean)) {
    mkdirSync(dirname(join(context, file)), { recursive: true })
    // A link stays the link it is, also one to a directory, such as a skill's.
    cpSync(join(root, file), join(context, file), { recursive: true, verbatimSymlinks: true })
  }
  const infra = join(context, "packages/infra/src")
  cpSync(join(root, "packages/infra/test/next-migration.ts"), join(infra, "migrations/9999_next.ts"))
  const sql = readFileSync(join(infra, "sql.ts"), "utf8")
  const start = "export const migrations = {"
  if (!sql.includes(start)) throw new Error("the list of migrations is not where setup.ts looks for it")
  const longer = `import next from "./migrations/9999_next.ts"\n${start} "9999_next": next,`
  writeFileSync(join(infra, "sql.ts"), sql.replace(start, longer))
  await bake(context, { app: tag })
}

/** One container that is the identity provider and the TLS in front of the dev jail's service, if there is one. */
export const startNeighbours = async (
  name: string,
  { image, tls, network }: { readonly image: string; readonly tls: string; readonly network: string },
  dev?: Sandbox,
) => {
  const code = ["tests/deploy/neighbours.ts", "tests/deploy/tls.ts", "packages/infra/test/issuer.ts"]
  await docker([
    ...["create", "--name", name, "--read-only", "--cap-drop", "ALL", "--publish", "127.0.0.1:0:443"],
    ...["--network", network, ...[names.issuer, names.devCompiler].flatMap((alias) => ["--network-alias", alias])],
    ...(dev === undefined ? [] : ["--env", `DEV_COMPILER=${dev.project}-compiler-1`]),
    ...["--volume", `${tls}:/tls:ro`, ...code.flatMap((file) => ["--volume", `${join(root, file)}:/repo/${file}:ro`])],
    ...["--entrypoint", "/nodejs/bin/node", image, "/repo/tests/deploy/neighbours.ts"],
  ])
  if (dev !== undefined) await docker(["network", "connect", `${dev.project}_compiler`, name])
  await docker(["start", name])
  return docker(["port", name, "443"])
}

export default async ({ provide }: TestProject) => {
  const id = `umilka-deploy-test-${randomBytes(4).toString("hex")}`
  const work = mkdtempSync(join(tmpdir(), `${id}-`))
  const [tls, copy] = [join(work, "tls"), join(work, "next")]
  for (const directory of [tls, copy]) mkdirSync(directory)
  const built = { app: `${id}:this`, next: `${id}:next`, compiler: `${id}:compiler` }
  const images = { ...built, app: TEST_APP_IMAGE ?? built.app, compiler: TEST_COMPILER_IMAGE ?? built.compiler }
  const sandboxes: Array<Sandbox> = []
  const stop = async () => {
    // Whatever was made, in the order that lets the next one go.
    await docker(["rm", "--force", id]).catch(() => undefined)
    await Promise.all(sandboxes.map((sandbox) => sandbox.stop()))
    await docker(["network", "rm", id]).catch(() => undefined)
    await docker(["rmi", "--force", ...Object.values(built)]).catch(() => undefined)
    rmSync(work, { recursive: true, force: true })
  }
  const start = async (kind: "nsjail" | "dev", joins?: Parameters<typeof startSandbox>[2]) => {
    const sandbox = await startSandbox(kind, images.compiler, joins)
    sandboxes.push(sandbox)
    return sandbox
  }
  try {
    makeCertificates(tls)
    if (TEST_APP_IMAGE === undefined || TEST_COMPILER_IMAGE === undefined) {
      await bake(root, { app: images.app, compiler: images.compiler })
    }
    // The second build finds the first one's installed packages in Docker's cache.
    const next = buildNext(copy, images.next)
    await docker(["network", "create", id])
    const [nsjail, dev] = await Promise.all([start("nsjail", { network: id, as: names.compiler }), start("dev"), next])
    const issuer = await startNeighbours(id, { image: images.app, tls, network: id }, dev)
    if (nsjail.directory === undefined) throw new Error("nsjail runs in a directory of its own")
    provide("surroundings", {
      ...{ images, tls, network: id, issuer },
      compiler: { project: nsjail.project, directory: nsjail.directory },
      tokens: { nsjail: nsjail.token, dev: dev.token },
    })
    return stop
  } catch (cause) {
    await stop()
    throw cause
  }
}
