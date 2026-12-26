/**
 * `node tools/release/publish.ts <directory of archives> <version> <commit>` pushes the images that were
 * scanned and tested, byte for byte, and writes published.json next to them. Only the last job of
 * .github/workflows/release.yml runs it. In this order:
 *
 *   1. What the registry already has is private; if the repository is public, both packages must already
 *      exist, because a workflow of a public repository creates a new package as public.
 *   2. No tag of this release belongs to other images. A release that stopped half way can go on; a
 *      version never changes.
 *   3. Push, the version last, so a version stands for a complete release. What stands for the same step goes
 *      side by side: most of the time goes by waiting for the registry.
 *   4. Each tag answers with the digest that was scanned, and a stranger gets none of them.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Fetch, type Image, images, isLocal, isPublic, nameOf, type Registry } from "./registry.ts"
import { main, run, skopeo, start } from "./tools.ts"
import { isVersion } from "./version.ts"

export interface Credentials {
  readonly user: string
  readonly password: string
}

export interface Release {
  /** Holds app.tar, compiler.tar and sources.tar, as `docker buildx bake release` writes them. */
  readonly archives: string
  readonly version: string
  /** The full commit. */
  readonly commit: string
}

export type Digests = Readonly<Record<Image | "sources", string>>
export type Visibility = "private" | "public"

interface Push {
  readonly archive: string
  readonly image: Image
  readonly tag: string
  readonly digest: string
}

/** The source code goes to both packages: who may pull an image may then pull its source. */
const plan = ({ version, commit }: Release, digests: Digests): ReadonlyArray<ReadonlyArray<Push>> => {
  const sources = (tag: string) =>
    images.map((image) => ({ archive: "sources.tar", image, tag: `${tag}-sources`, digest: digests.sources }))
  const programs = (tag: string) =>
    images.map((image) => ({ archive: `${image.slice("umilka-".length)}.tar`, image, tag, digest: digests[image] }))
  return [[...sources(commit), ...programs(commit)], sources(version), programs(version)]
}

/** Does it for all of them side by side, and ends when every one has ended: nothing goes on after a failure. */
const forAll = async <A, B>(list: ReadonlyArray<A>, what: (one: A) => Promise<B>): Promise<ReadonlyArray<B>> => {
  const ended = await Promise.allSettled(list.map(what))
  return ended.map((one) => {
    if (one.status === "rejected") throw one.reason
    return one.value
  })
}

export const publish = async (
  registry: Registry,
  credentials: Credentials,
  release: Release,
  repository: Visibility = "public",
): Promise<Digests> => {
  const { archives, version, commit } = release
  if (!isVersion(version)) throw new Error(`${version} is not a version like 1.2.3`)
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`${commit} is not a full commit`)
  const work = mkdtempSync(join(tmpdir(), "umilka-publish-"))
  try {
    const auth = Buffer.from(`${credentials.user}:${credentials.password}`).toString("base64")
    writeFileSync(join(work, "auth.json"), JSON.stringify({ auths: { [registry.host]: { auth } } }), { mode: 0o600 })
    const call = (command: string, ...args: ReadonlyArray<string>) =>
      start("docker", [
        ...["run", "--rm", "--network", "host", "--volume", `${resolve(archives)}:/archives:ro`],
        ...["--volume", `${work}:/work`, skopeo, command, "--authfile", "/work/auth.json", ...args],
      ])
    const tls = (option: string) => (isLocal(registry) ? [`--${option}=false`] : [])

    /** The digest behind a tag, or undefined when there is no such tag. Any other failure is one. */
    const digestAt = async (image: Image, tag: string): Promise<string | undefined> => {
      const target = `docker://${nameOf(registry, image)}:${tag}`
      try {
        return await call("inspect", "--no-tags", "--format", "{{.Digest}}", ...tls("tls-verify"), target)
      } catch (cause) {
        // Before the first release there is no package, and registries say so in three ways. "Denied" can also
        // mean that these credentials may not read it: then the push fails, or the check after it.
        if (cause instanceof Error && /manifest unknown|name unknown|\bdenied\b/i.test(cause.message)) return undefined
        throw cause
      }
    }

    /** Whether the package already exists with at least one tag and these credentials can read it. */
    const packageExists = async (image: Image): Promise<boolean> => {
      const target = `docker://${nameOf(registry, image)}`
      try {
        const { Tags }: { Tags?: ReadonlyArray<string> | null } = JSON.parse(
          await call("list-tags", ...tls("tls-verify"), target),
        )
        return Array.isArray(Tags) && Tags.length > 0
      } catch (cause) {
        if (
          cause instanceof Error &&
          /manifest unknown|name unknown|not known to registry|\bnot found\b|\bdenied\b/i.test(cause.message)
        )
          return false
        throw cause
      }
    }

    const digests = digestsOf(archives)
    for (const [image, archive] of [
      ["umilka-app", "app.tar"],
      ["umilka-compiler", "compiler.tar"],
    ] as const) {
      const { config }: { config: { Labels?: Record<string, string> } } = JSON.parse(
        await call("inspect", "--config", `oci-archive:/archives/${archive}`),
      )
      const label = (name: string) => config.Labels?.[`org.opencontainers.image.${name}`]
      if (label("version") !== version || label("revision") !== commit)
        throw new Error(
          `${archive} is ${image} ${label("version")} of ${label("revision")}, not ${version} of ${commit}`,
        )
    }

    for (const image of images)
      if (await isPublic(registry, image))
        throw new Error(`${nameOf(registry, image)} is public. Nothing was pushed. Make the package private first.`)
    if (repository === "public")
      for (const image of images)
        if (!(await packageExists(image)))
          throw new Error(
            `${nameOf(registry, image)} does not exist yet, or this workflow cannot read it. Nothing was pushed, ` +
              "because a workflow of a public repository creates a new package as public. Push a first image by " +
              "hand with a personal access token (no org.opencontainers.image.source label), check that the " +
              'package is private, grant this repository write access under "Manage Actions access", and run ' +
              "this job again.",
          )
    const steps = plan(release, digests)
    const present = await forAll(steps, (pushes) =>
      forAll(pushes, async (push) => ({ ...push, now: await digestAt(push.image, push.tag) })),
    )
    for (const { image, tag, digest, now } of present.flat())
      if (now !== undefined && now !== digest)
        throw new Error(
          `${nameOf(registry, image)}:${tag} exists and is another image (${now}). Release a new version.`,
        )
    for (const pushes of present)
      await forAll(pushes, async ({ archive, image, tag, now }) => {
        if (now !== undefined) return
        await call(
          ...(["copy", "--all", "--preserve-digests", "--retry-times", "3", ...tls("dest-tls-verify")] as const),
          `oci-archive:/archives/${archive}`,
          `docker://${nameOf(registry, image)}:${tag}`,
        )
        process.stdout.write(`pushed ${nameOf(registry, image)}:${tag}\n`)
      })
    await forAll(steps.flat(), async ({ image, tag, digest }) => {
      const now = await digestAt(image, tag)
      if (now !== digest) throw new Error(`${nameOf(registry, image)}:${tag} is ${now}, not the image that was scanned`)
      for (const reference of [tag, digest])
        if (await isPublic(registry, image, reference))
          throw new Error(
            `${nameOf(registry, image)} IS PUBLIC: anybody can pull ${reference}. Make the package private now, ` +
              "in its settings on GitHub.",
          )
    })
    return digests
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** The digest of what each archive holds, which is the one the registry will have. */
export const digestsOf = (archives: string): Digests => {
  const digest = (archive: string) => {
    const index = run("tar", ["--extract", "--to-stdout", "--file", join(archives, archive), "index.json"])
    const { manifests }: { manifests: ReadonlyArray<{ digest: string }> } = JSON.parse(index)
    const [only, ...others] = manifests
    if (only === undefined || others.length > 0) throw new Error(`${archive} does not hold exactly one image`)
    return only.digest
  }
  return {
    "umilka-app": digest("app.tar"),
    "umilka-compiler": digest("compiler.tar"),
    sources: digest("sources.tar"),
  }
}

/**
 * Whether GitHub says the repository is private or public. A workflow of a public repository creates new
 * packages as public, so `publish` refuses to create one unless GitHub explicitly says private.
 */
export const repositoryVisibility = async (
  repository: string,
  token: string,
  request: Fetch = fetch,
): Promise<Visibility> => {
  const answer = await request(`https://api.github.com/repos/${repository}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(30_000),
  })
  if (!answer.ok) throw new Error(`cannot tell whether the repository is private: GitHub answered ${answer.status}`)
  const { private: isPrivate }: { private?: unknown } = await answer.json()
  if (typeof isPrivate !== "boolean")
    throw new Error("cannot tell whether the repository is private: GitHub did not say")
  return isPrivate ? "private" : "public"
}

if (import.meta.main) {
  await main(async () => {
    const [archives, version, commit] = process.argv.slice(2)
    const { GITHUB_REPOSITORY, GITHUB_ACTOR, GITHUB_TOKEN } = process.env
    if (archives === undefined || version === undefined || commit === undefined)
      throw new Error("usage: publish.ts <directory of archives> <version> <commit>")
    if (!GITHUB_REPOSITORY || !GITHUB_ACTOR || !GITHUB_TOKEN)
      throw new Error("this runs in .github/workflows/release.yml; docs/RELEASES.md says how a release is made")
    const repository = await repositoryVisibility(GITHUB_REPOSITORY, GITHUB_TOKEN)
    const registry = { host: "ghcr.io", owner: GITHUB_REPOSITORY.split("/")[0]?.toLowerCase() ?? "" }
    const digests = await publish(
      registry,
      { user: GITHUB_ACTOR, password: GITHUB_TOKEN },
      { archives, version, commit },
      repository,
    )
    writeFileSync(join(archives, "published.json"), `${JSON.stringify({ registry, digests }, null, 1)}\n`)
    process.stdout.write(`${readFileSync(join(archives, "published.json"), "utf8")}`)
  })
}
