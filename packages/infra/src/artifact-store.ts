/**
 * Compile outputs on disk, least recently used out first.
 *
 * One file per cache key, `<root>/<aa>/<key>`: a JSON line, then the program's bytes. One file
 * means one rename, so a reader never sees half an entry and a crash leaves at most a `.tmp` that
 * the next start removes. The index (sizes and order) is in memory and rebuilt from the directory
 * at boot; file times keep the order across restarts. Everything here can be recompiled, so a
 * damaged entry is a miss, not an error.
 */
import { type Dirent, promises as fs } from "node:fs"
import { join } from "node:path"
import { ArtifactStore, type CacheableOutput, type CachedOutput } from "@workspace/app"
import { ArtifactId, contentDigest, Diagnostic, Digest } from "@workspace/domain"
import { Effect, Layer, Option, Schema } from "effect"

const Header = Schema.fromJsonString(
  Schema.TaggedUnion({
    Compiled: { warnings: Schema.Array(Diagnostic), bytes: Schema.Int },
    CompileFailed: { diagnostics: Schema.Array(Diagnostic) },
    LimitExceeded: { limit: Schema.Literal("output") },
  }),
)
const encodeHeader = Schema.encodeSync(Header)
const decodeHeader = Schema.decodeUnknownOption(Header)

/** Derived from the key, which only someone with the exact source can compute. */
export const artifactIdOf = (key: Digest): ArtifactId => ArtifactId.make(contentDigest(key))

const isMissing = (cause: unknown): boolean => cause instanceof Error && "code" in cause && cause.code === "ENOENT"

const attempt = <A>(run: () => Promise<A>): Effect.Effect<A> => Effect.orDie(Effect.tryPromise(run))

interface Entry {
  readonly output: CachedOutput
  readonly wasm: Uint8Array | null
}

const parse = (key: Digest, bytes: Uint8Array): Option.Option<Entry> => {
  const end = bytes.indexOf(0x0a)
  if (end < 0) return Option.none()
  return Option.flatMap(
    decodeHeader(new TextDecoder().decode(bytes.subarray(0, end))),
    (header): Option.Option<Entry> => {
      if (header._tag !== "Compiled") return Option.some({ output: header, wasm: null })
      const wasm = bytes.subarray(end + 1)
      // Shorter than it says: the machine stopped before the bytes reached the disk.
      if (wasm.length !== header.bytes) return Option.none()
      return Option.some({
        output: { _tag: "Compiled", artifactId: artifactIdOf(key), warnings: header.warnings },
        wasm,
      })
    },
  )
}

const serialize = (output: CacheableOutput): Uint8Array => {
  const wasm = output._tag === "Compiled" ? output.wasm : new Uint8Array()
  const header = encodeHeader(
    output._tag === "Compiled" ? { _tag: "Compiled", warnings: output.warnings, bytes: wasm.length } : output,
  )
  return Buffer.concat([Buffer.from(`${header}\n`), wasm])
}

export const ArtifactStoreFs = (options: {
  readonly directory: string
  readonly maxBytes: number
}): Layer.Layer<ArtifactStore> =>
  Layer.effect(
    ArtifactStore,
    Effect.gen(function* () {
      const { directory, maxBytes } = options
      /** Size by key, least recently used first: a Map keeps insertion order. */
      const sizes = new Map<Digest, number>()
      const keyOf = new Map<ArtifactId, Digest>()
      let total = 0

      const pathOf = (key: Digest) => join(directory, key.slice(0, 2), key)

      const forget = (key: Digest) => {
        total -= sizes.get(key) ?? 0
        sizes.delete(key)
        keyOf.delete(artifactIdOf(key))
      }
      const remember = (key: Digest, size: number) => {
        forget(key)
        sizes.set(key, size)
        keyOf.set(artifactIdOf(key), key)
        total += size
      }

      const drop = async (key: Digest) => {
        forget(key)
        await fs.rm(pathOf(key), { force: true })
      }

      /** Down to the limit, but never the entry just written: its reader is on the way. */
      const evict = async () => {
        while (total > maxBytes && sizes.size > 1) {
          const [oldest] = sizes.keys()
          if (oldest === undefined) return
          await drop(oldest)
        }
      }

      const load = async (key: Digest): Promise<Option.Option<Entry>> => {
        const size = sizes.get(key)
        if (size === undefined) return Option.none()
        const path = pathOf(key)
        let bytes: Uint8Array
        try {
          bytes = await fs.readFile(path)
        } catch (cause) {
          if (!isMissing(cause)) throw cause
          forget(key)
          return Option.none()
        }
        const entry = parse(key, bytes)
        if (Option.isNone(entry)) {
          await drop(key)
          return entry
        }
        // Evicted while it was being read: usable once more, but not to be counted again.
        if (sizes.has(key)) {
          remember(key, size)
          const now = new Date()
          await fs.utimes(path, now, now).catch((cause) => {
            if (!isMissing(cause)) throw cause
          })
        }
        return entry
      }

      const scan = async () => {
        await fs.mkdir(directory, { recursive: true })
        const found: Array<{ readonly key: Digest; readonly size: number; readonly usedAt: number }> = []
        const isKey = Schema.is(Digest)
        for (const file of await fs.readdir(directory, { recursive: true, withFileTypes: true })) {
          const entry: Dirent = file
          if (!entry.isFile()) continue
          const path = join(entry.parentPath, entry.name)
          if (!isKey(entry.name)) {
            await fs.rm(path, { force: true })
            continue
          }
          const { size, mtimeMs } = await fs.stat(path)
          found.push({ key: entry.name, size, usedAt: mtimeMs })
        }
        for (const { key, size } of found.sort((a, b) => a.usedAt - b.usedAt)) remember(key, size)
        await evict()
      }
      yield* attempt(scan)

      return ArtifactStore.of({
        lookup: (key) => attempt(() => load(key)).pipe(Effect.map(Option.map(({ output }) => output))),
        read: (id) =>
          attempt(async () => {
            const key = keyOf.get(id)
            return key === undefined ? Option.none() : await load(key)
          }).pipe(Effect.map(Option.flatMap(({ wasm }) => Option.fromNullishOr(wasm)))),
        put: (key, output) =>
          attempt(async () => {
            const bytes = serialize(output)
            const path = pathOf(key)
            const temporary = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
            await fs.mkdir(join(directory, key.slice(0, 2)), { recursive: true })
            await fs.writeFile(temporary, bytes, { mode: 0o600 })
            await fs.rename(temporary, path)
            remember(key, bytes.length)
            await evict()
            return output._tag === "Compiled"
              ? { _tag: "Compiled" as const, artifactId: artifactIdOf(key), warnings: output.warnings }
              : output
          }),
      })
    }),
  )
