/** Image archives in the shape `docker buildx bake release` writes, but tiny: an index with one image in it. */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"

const oci = "application/vnd.oci.image"

const writeArchive = (work: string, file: string, version: string, commit: string, content: string) => {
  const layout = mkdtempSync(join(work, "layout-"))
  mkdirSync(join(layout, "blobs/sha256"), { recursive: true })
  const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex")
  const blob = (mediaType: string, data: Buffer) => {
    writeFileSync(join(layout, "blobs/sha256", hash(data)), data)
    return { mediaType, digest: `sha256:${hash(data)}`, size: data.length }
  }
  const json = (mediaType: string, value: object) => blob(mediaType, Buffer.from(JSON.stringify(value)))
  const platform = { os: "linux", architecture: "amd64" }
  // Two blocks of zeros are an empty tar file.
  const layer = Buffer.alloc(1024)
  const Labels = { "org.opencontainers.image.version": version, "org.opencontainers.image.revision": commit, content }
  const config = json(`${oci}.config.v1+json`, {
    ...{ ...platform, config: { Labels } },
    rootfs: { type: "layers", diff_ids: [`sha256:${hash(layer)}`] },
  })
  const layers = [blob(`${oci}.layer.v1.tar+gzip`, gzipSync(layer))]
  const mediaType = `${oci}.manifest.v1+json`
  const manifest = json(mediaType, { schemaVersion: 2, mediaType, config, layers })
  const indexType = `${oci}.index.v1+json`
  const index = json(indexType, { schemaVersion: 2, mediaType: indexType, manifests: [{ ...manifest, platform }] })
  writeFileSync(join(layout, "oci-layout"), '{"imageLayoutVersion":"1.0.0"}')
  writeFileSync(join(layout, "index.json"), JSON.stringify({ schemaVersion: 2, manifests: [index] }))
  execFileSync("tar", ["--create", "--file", file, "--directory", layout, "oci-layout", "index.json", "blobs"])
}

/** A directory with app.tar, compiler.tar and sources.tar. Another `content` makes other images. */
export const writeArchives = (work: string, version: string, commit: string, content = "first"): string => {
  const directory = mkdtempSync(join(work, "archives-"))
  for (const name of ["app", "compiler", "sources"])
    writeArchive(work, join(directory, `${name}.tar`), version, commit, `${name} ${content}`)
  return directory
}
