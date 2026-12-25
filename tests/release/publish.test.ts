/**
 * The push of a release, against registries on this machine: one that asks for a password, as a private
 * package does, and one that is open to everybody. RELEASE_IMAGES names a directory of finished images with
 * their VERSION and REVISION, and then those go through it too.
 */
import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { digestsOf, publish } from "../../tools/release/publish.ts"
import { images, manifestTypes, nameOf, type Registry } from "../../tools/release/registry.ts"
import { skopeo } from "../../tools/release/tools.ts"
import { writeArchives } from "./archives.ts"

const registryImage =
  "docker.io/library/registry:3@sha256:5632e29d4a6e320ed59c1a137df0eb5180f5902d27f737f7ff0e337b5c4efa04"
const credentials = { user: "umilka", password: "rehearsal" }
/** The password above, as bcrypt: this registry takes nothing else. */
const passwordFile = "umilka:$2y$05$umilkaumilkaumilkaumi.9klbz7.UKcNK7I9Nsk0ozqiYqg9cFpG\n"
const commit = "c".repeat(40)

const docker = (...args: ReadonlyArray<string>) => execFileSync("docker", [...args], { encoding: "utf8" }).trim()
const work = mkdtempSync(join(tmpdir(), "umilka-release-test-"))
const started: Array<string> = []

const startRegistry = async (...options: ReadonlyArray<string>): Promise<Registry> => {
  const name = `umilka-release-test-${randomBytes(4).toString("hex")}`
  started.push(name)
  const args = ["--detach", "--name", name, "--publish", "127.0.0.1:0:5000"]
  docker("run", ...args, "--env", "OTEL_TRACES_EXPORTER=none", ...options, registryImage)
  const host = `localhost:${docker("port", name, "5000").split(":").at(-1)}`
  await expect
    .poll(
      () =>
        fetch(`http://${host}/v2/`).then(
          ({ status }) => status,
          () => 0,
        ),
      { timeout: 20_000 },
    )
    .not.toBe(0)
  return { host, owner: "somebody" }
}

const startPrivate = () =>
  startRegistry(
    ...["--volume", `${join(work, "htpasswd")}:/htpasswd:ro`, "--env", "REGISTRY_AUTH=htpasswd"],
    ...["--env", "REGISTRY_AUTH_HTPASSWD_REALM=test", "--env", "REGISTRY_AUTH_HTPASSWD_PATH=/htpasswd"],
  )

/** The digest a signed-in reader gets, or the status when there is none. */
const pull = async ({ host, owner }: Registry, image: string, reference: string) => {
  const authorization = `Basic ${Buffer.from(`${credentials.user}:${credentials.password}`).toString("base64")}`
  const headers = { authorization, accept: manifestTypes }
  const answer = await fetch(`http://${host}/v2/${owner}/${image}/manifests/${reference}`, { headers })
  return answer.ok ? answer.headers.get("docker-content-digest") : answer.status
}

beforeAll(() => writeFileSync(join(work, "htpasswd"), passwordFile))
afterAll(() => {
  if (started.length > 0) docker("rm", "--force", "--volumes", ...started)
  rmSync(work, { recursive: true, force: true })
})

describe("a release", () => {
  const { RELEASE_IMAGES, VERSION = "", REVISION = "" } = process.env
  const finished = RELEASE_IMAGES === undefined ? [] : [[RELEASE_IMAGES, VERSION, REVISION] as const]

  it.for([["small ones", "1.0.0", commit] as const, ...finished])(
    "of %s has every tag",
    async ([from, version, revision]) => {
      const archives = from === "small ones" ? writeArchives(work, version, revision) : from
      const registry = await startPrivate()
      const digests = await publish(registry, credentials, { archives, version, commit: revision }, "private")
      expect(digests).toEqual(digestsOf(archives))
      for (const image of images)
        for (const tag of [version, revision]) {
          expect(await pull(registry, image, tag), `${image}:${tag}`).toBe(digests[image])
          expect(await pull(registry, image, `${tag}-sources`), `${image}:${tag}-sources`).toBe(digests.sources)
        }
    },
  )

  it("from a public repository goes on when both packages exist and are private", async () => {
    const registry = await startPrivate()
    const first = writeArchives(work, "0.1.0", commit)
    await publish(registry, credentials, { archives: first, version: "0.1.0", commit }, "private")

    const nextCommit = "d".repeat(40)
    const second = writeArchives(work, "0.2.0", nextCommit, "second")
    const digests = await publish(registry, credentials, { archives: second, version: "0.2.0", commit: nextCommit })
    expect(digests).toEqual(digestsOf(second))
    for (const image of images)
      for (const tag of ["0.2.0", nextCommit]) {
        expect(await pull(registry, image, tag), `${image}:${tag}`).toBe(digests[image])
        expect(await pull(registry, image, `${tag}-sources`), `${image}:${tag}-sources`).toBe(digests.sources)
      }
  })

  it("from a public repository stops before pushing when a package is missing", async () => {
    const registry = await startPrivate()
    const archives = writeArchives(work, "1.0.0", commit)
    const missingBoth = publish(registry, credentials, { archives, version: "1.0.0", commit }, "public")
    await expect(missingBoth).rejects.toThrow(/does not exist yet[\s\S]*Nothing was pushed[\s\S]*by hand/)
    expect(await pull(registry, "umilka-app", "1.0.0")).toBe(404)

    // Even when the first package exists privately, a missing second package stops before anything is pushed.
    docker(
      ...["run", "--rm", "--network", "host", "--volume", `${archives}:/archives:ro`, skopeo, "copy"],
      ...["--dest-tls-verify=false", "--dest-creds", `${credentials.user}:${credentials.password}`],
      "oci-archive:/archives/app.tar",
      `docker://${nameOf(registry, "umilka-app")}:seed`,
    )
    const missingOne = publish(registry, credentials, { archives, version: "1.0.0", commit }, "public")
    await expect(missingOne).rejects.toThrow(`${nameOf(registry, "umilka-compiler")} does not exist yet`)
    expect(await pull(registry, "umilka-app", "1.0.0")).toBe(404)
    expect(await pull(registry, "umilka-compiler", "1.0.0")).toBe(404)
  })

  it("that stopped half way goes on, and never replaces what is there", async () => {
    const [registry, archives] = [await startPrivate(), writeArchives(work, "1.0.0", commit)]
    const release = { archives, version: "1.0.0", commit }
    const digests = await publish(registry, credentials, release, "private")
    await expect(publish(registry, credentials, release, "public")).resolves.toEqual(digests)

    const other = writeArchives(work, "1.0.0", commit, "second")
    await expect(publish(registry, credentials, { ...release, archives: other }, "public")).rejects.toThrow(
      "is another image",
    )
    expect(await pull(registry, "umilka-app", "1.0.0")).toBe(digests["umilka-app"])
  })

  it("does not take images of another version or commit", async () => {
    const [registry, archives] = [await startPrivate(), writeArchives(work, "1.0.0", commit)]
    const wrong = [
      { version: "1.0.1", commit },
      { version: "1.0.0", commit: "d".repeat(40) },
    ]
    for (const release of wrong)
      await expect(publish(registry, credentials, { archives, ...release }, "private")).rejects.toThrow(
        "app.tar is umilka-app 1.0.0",
      )
    expect(await pull(registry, "umilka-app", "1.0.1")).toBe(404)
  })

  it("fails when a stranger can pull it, and pushes nothing to a package that is public already", async () => {
    const registry = await startRegistry()
    const archives = writeArchives(work, "1.0.0", commit)
    const pushed = publish(registry, credentials, { archives, version: "1.0.0", commit }, "private")
    await expect(pushed).rejects.toThrow(`${nameOf(registry, "umilka-app")} IS PUBLIC`)
    const next = { version: "1.0.1", commit: "d".repeat(40) }
    const again = publish(
      registry,
      credentials,
      { archives: writeArchives(work, next.version, next.commit), ...next },
      "public",
    )
    await expect(again).rejects.toThrow("is public. Nothing was pushed")
    for (const tag of [next.version, next.commit]) expect(await pull(registry, "umilka-app", tag)).toBe(404)
  })

  it("stops before pushing when package visibility cannot be told", async () => {
    const methods: Array<string> = []
    const server = createServer((request, response) => {
      methods.push(request.method ?? "")
      response.writeHead(503).end()
    })
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
    try {
      const address = server.address()
      if (address === null || typeof address === "string") throw new Error("no port")
      const registry = { host: `localhost:${address.port}`, owner: "somebody" }
      const archives = writeArchives(work, "1.0.0", commit)
      await expect(publish(registry, credentials, { archives, version: "1.0.0", commit }, "public")).rejects.toThrow(
        `cannot tell whether ${nameOf(registry, "umilka-app")} is private: the registry answered 503`,
      )
      expect(methods).toEqual(["GET"])
    } finally {
      await new Promise<void>((closed) => server.close(() => closed()))
    }
  })

  it("fails with a wrong password", async () => {
    const [registry, archives] = [await startPrivate(), writeArchives(work, "1.0.0", commit)]
    const pushed = publish(
      registry,
      { ...credentials, password: "wrong" },
      { archives, version: "1.0.0", commit },
      "public",
    )
    await expect(pushed).rejects.toThrow(/unauthorized|authentication required/i)
  })
})
