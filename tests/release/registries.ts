/** Registries for one test file: one that asks for a password, as a private package does, and one open to everybody. */
import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, expect } from "vitest"
import { digestsOf, publish, type Release } from "../../tools/release/publish.ts"
import { images, manifestTypes, type Registry } from "../../tools/release/registry.ts"

const registryImage =
  "docker.io/library/registry:3@sha256:5632e29d4a6e320ed59c1a137df0eb5180f5902d27f737f7ff0e337b5c4efa04"
export const credentials = { user: "umilka", password: "rehearsal" }
/** The password above, as bcrypt: this registry takes nothing else. */
const passwordFile = "umilka:$2y$05$umilkaumilkaumilkaumi.9klbz7.UKcNK7I9Nsk0ozqiYqg9cFpG\n"

export const docker = (...args: ReadonlyArray<string>) => execFileSync("docker", [...args], { encoding: "utf8" }).trim()
/** A directory for one test file. */
export const work = mkdtempSync(join(tmpdir(), "umilka-release-test-"))
const started: Array<string> = []

export const startRegistry = async (...options: ReadonlyArray<string>): Promise<Registry> => {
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

/** The tags that were pushed to a registry, in the order in which it had them complete. */
export const pushedTags = ({ host }: Registry): ReadonlyArray<string> => {
  const name = docker("ps", "--quiet", "--filter", `publish=${host.split(":").at(-1)}`)
  // Its lines for a person go to one stream and those for a machine to the other: one of them is enough.
  const log = execFileSync("docker", ["logs", name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  return [...log.matchAll(/"PUT \/v2\/somebody\/([\w-]+)\/manifests\/([^ "]+) HTTP[^"]*" 201/g)]
    .map(([, image, reference]) => `${image}:${reference}`)
    .filter((tag) => !tag.includes(":sha256:"))
}

export const startPrivate = () =>
  startRegistry(
    ...["--volume", `${join(work, "htpasswd")}:/htpasswd:ro`, "--env", "REGISTRY_AUTH=htpasswd"],
    ...["--env", "REGISTRY_AUTH_HTPASSWD_REALM=test", "--env", "REGISTRY_AUTH_HTPASSWD_PATH=/htpasswd"],
  )

/** The digest a signed-in reader gets, or the status when there is none. */
export const pull = async ({ host, owner }: Registry, image: string, reference: string) => {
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

/** Pushes a release to a private registry, and looks for all that has to be there afterwards. */
export const expectEveryTag = async (release: Release): Promise<void> => {
  const { archives, version, commit } = release
  const registry = await startPrivate()
  const digests = await publish(registry, credentials, release, "private")
  expect(digests).toEqual(digestsOf(archives))
  for (const image of images)
    for (const tag of [version, commit]) {
      expect(await pull(registry, image, tag), `${image}:${tag}`).toBe(digests[image])
      expect(await pull(registry, image, `${tag}-sources`), `${image}:${tag}-sources`).toBe(digests.sources)
    }
}
