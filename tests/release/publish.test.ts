/**
 * The push of a release, against registries on this machine, with images made up for it. finished.test.ts does it
 * with real ones.
 */
import { execFileSync } from "node:child_process"
import { createServer } from "node:http"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { digestsOf, publish } from "../../tools/release/publish.ts"
import { images, nameOf } from "../../tools/release/registry.ts"
import { skopeo } from "../../tools/release/tools.ts"
import { writeArchives } from "./archives.ts"
import {
  credentials,
  docker,
  expectEveryTag,
  pull,
  pushedTags,
  startPrivate,
  startRegistry,
  work,
} from "./registries.ts"

const commit = "c".repeat(40)

describe("a release", () => {
  it("of small ones has every tag", () =>
    expectEveryTag({ archives: writeArchives(work, "1.0.0", commit), version: "1.0.0", commit }))

  it("has its version last, so a version stands for a complete release", async () => {
    const registry = await startPrivate()
    const archives = writeArchives(work, "1.0.0", commit)
    await publish(registry, credentials, { archives, version: "1.0.0", commit }, "private")
    const tags = pushedTags(registry)
    const both = (tag: string) => images.map((image) => `${image}:${tag}`)
    expect(tags.slice(0, 4).toSorted()).toEqual([...both(commit), ...both(`${commit}-sources`)].toSorted())
    expect(tags.slice(4, 6).toSorted()).toEqual(both("1.0.0-sources"))
    expect(tags.slice(6).toSorted()).toEqual(both("1.0.0"))
  })

  it("has no version when a push before it failed", async () => {
    const [registry, archives] = [await startPrivate(), writeArchives(work, "1.0.0", commit)]
    // Its index names an image that is not in it.
    execFileSync("tar", ["--delete", "--file", join(archives, "sources.tar"), "blobs"])
    await expect(publish(registry, credentials, { archives, version: "1.0.0", commit }, "private")).rejects.toThrow()
    expect(pushedTags(registry).filter((tag) => tag.includes(":1.0.0"))).toEqual([])
  })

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
