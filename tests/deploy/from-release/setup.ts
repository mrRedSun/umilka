/**
 * What `pnpm check:upgrade` needs around the app: the images of both versions, the operator's files of the
 * old one from its tag, a compile machine installed from those, and the identity provider.
 */
import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TestProject } from "vitest/node"
import { docker, installNsjail } from "../../support/sandbox.ts"
import { bake, startNeighbours } from "../setup.ts"
import { makeCertificates, names } from "../tls.ts"

const root = join(import.meta.dirname, "../../..")

/** The `deploy` directory and the image of the compile machine, for each of the two versions. */
interface Version {
  readonly files: string
  readonly compiler: string
  readonly name: string
}
declare module "vitest" {
  export interface ProvidedContext {
    readonly release: { readonly old: Version; readonly next: Version }
  }
}

const git = (...args: ReadonlyArray<string>) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()

const labelsOf = async (image: string) => {
  const said = await docker(["image", "inspect", image, "--format", "{{json .Config.Labels}}"]).catch((cause) => {
    throw new Error(`the image ${image} is not on this machine: pull or load it first`, { cause })
  })
  const labels: Record<string, string> | null = JSON.parse(said)
  return {
    version: labels?.["org.opencontainers.image.version"] ?? "",
    revision: labels?.["org.opencontainers.image.revision"] ?? "",
  }
}

/** The names in the environment. The new ones may be left out, both of them: then this checkout is built. */
const given = () => {
  const { OLD_APP_IMAGE, OLD_COMPILER_IMAGE, NEW_APP_IMAGE, NEW_COMPILER_IMAGE } = process.env
  if (!OLD_APP_IMAGE || !OLD_COMPILER_IMAGE) {
    throw new Error("name the images of the release that runs now: OLD_APP_IMAGE and OLD_COMPILER_IMAGE")
  }
  if (!NEW_APP_IMAGE !== !NEW_COMPILER_IMAGE) {
    throw new Error("name both NEW_APP_IMAGE and NEW_COMPILER_IMAGE, or neither to build them from this checkout")
  }
  return {
    old: { app: OLD_APP_IMAGE, compiler: OLD_COMPILER_IMAGE },
    next: NEW_APP_IMAGE && NEW_COMPILER_IMAGE ? { app: NEW_APP_IMAGE, compiler: NEW_COMPILER_IMAGE } : undefined,
  }
}

/** The version that both images of a release say they are, whose tag has to be the source of both. */
const released = async (images: { readonly app: string; readonly compiler: string }) => {
  const [app, compiler] = await Promise.all([labelsOf(images.app), labelsOf(images.compiler)])
  if (app.version === "" || app.version !== compiler.version) {
    throw new Error(
      `the old images must be of one release, and they say "${app.version}" (app) and "${compiler.version}"`,
    )
  }
  const tag = `v${app.version}`
  let commit: string
  try {
    commit = git("rev-parse", "--verify", `${tag}^{commit}`)
  } catch (cause) {
    throw new Error(`there is no tag ${tag} here: git fetch --tags`, { cause })
  }
  for (const { revision } of [app, compiler]) {
    if (revision !== commit) throw new Error(`an old image was built from "${revision}", and ${tag} is ${commit}`)
  }
  return { tag, name: `${app.version} (${commit.slice(0, 7)})` }
}

export default async ({ provide }: TestProject) => {
  const images = given()
  const old = await released(images.old)
  if (images.next !== undefined) await Promise.all([labelsOf(images.next.app), labelsOf(images.next.compiler)])

  const id = `umilka-upgrade-test-${randomBytes(4).toString("hex")}`
  const work = mkdtempSync(join(tmpdir(), `${id}-`))
  const tls = join(work, "tls")
  mkdirSync(tls)
  const built = images.next === undefined ? { app: `${id}:app`, compiler: `${id}:compiler` } : undefined
  const next = images.next ?? { app: `${id}:app`, compiler: `${id}:compiler` }

  // How to take back what was made, registered as it is made. Docker takes no offence at a container or an image
  // that is not there, and does at a network.
  const undo: Array<() => unknown> = [() => rmSync(work, { recursive: true, force: true })]
  const stop = async () => {
    // The last one first. One that fails keeps none of the others.
    const failed: Array<unknown> = []
    for (const take of undo.splice(0).reverse()) {
      try {
        await take()
      } catch (cause) {
        failed.push(cause)
      }
    }
    if (failed.length > 0) throw new AggregateError(failed, `some of ${id} could not be removed`)
  }

  try {
    const files = join(work, "old")
    mkdirSync(files)
    git("archive", "--output", join(work, "old.tar"), old.tag, "deploy")
    execFileSync("tar", ["-xf", join(work, "old.tar"), "-C", files])

    let to: string
    if (built === undefined) {
      const { version, revision } = await labelsOf(next.app)
      to = `${next.app} (version "${version}", revision "${revision.slice(0, 7)}")`
    } else {
      const changes = git("status", "--porcelain") === "" ? "" : " with uncommitted changes"
      to = `this checkout at ${git("rev-parse", "--short", "HEAD")}${changes}`
      undo.push(() => docker(["rmi", "--force", built.app, built.compiler]))
      await bake(root, built)
    }
    process.stdout.write(`upgrade check: from ${old.name} to ${to}, and back\n`)

    makeCertificates(tls)
    await docker(["network", "create", id])
    undo.push(() => docker(["network", "rm", id]))
    const token = randomBytes(32).toString("hex")
    const joins = { network: id, as: names.compiler }
    const compilerFiles = join(files, "deploy/compiler")
    const directory = await installNsjail(token, images.old.compiler, joins, undefined, compilerFiles)
    const machine = { project: `${id}-machine`, directory }
    undo.push(async () => {
      const project = ["compose", "--project-directory", directory, "-p", machine.project]
      await docker([...project, "down", "--volumes", "--timeout", "5"])
      rmSync(directory, { recursive: true, force: true })
    })
    await docker(
      [
        ...["compose", "--project-directory", directory, "-p", machine.project],
        ...["up", "--detach", "--wait", "--no-build"],
      ],
      { COMPILER_IMAGE: images.old.compiler },
    )
    undo.push(() => docker(["rm", "--force", "--volumes", id]))
    const issuer = await startNeighbours(id, { image: images.old.app, tls, network: id })

    provide("surroundings", {
      images: { app: images.old.app, next: next.app, compiler: images.old.compiler },
      ...{ tls, network: id, issuer, compiler: machine },
      // There is no dev jail here.
      tokens: { nsjail: token, dev: "" },
    })
    provide("release", {
      old: { files: join(files, "deploy"), compiler: images.old.compiler, name: old.name },
      next: { files: join(root, "deploy"), compiler: next.compiler, name: to },
    })
    return stop
  } catch (cause) {
    // What could not be removed must not take the place of why the setup failed.
    await stop().catch((failure) => process.stderr.write(`${failure}\n`))
    throw cause
  }
}
