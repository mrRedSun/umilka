/**
 * Texts the licences oblige us to ship, read once at boot. A missing one stops the boot: serving
 * the material without its licence is the one thing this app must not do by accident.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Context, Data, Effect, Layer, Schema } from "effect"

/** File names in LICENSES/, and what each covers. */
const licenceTexts = [
  "Apache-2.0.txt",
  "CC-BY-4.0.txt",
  "OFL-1.1-Handjet.txt",
  "OFL-1.1-Mona-Sans.txt",
  "shadcn-ui.txt",
] as const
/** The licence of every npm package in the browser bundle, as one text. */
const packagesText = "browser-packages.txt"

/** Written by the builds: tools/notices, for the bundles and for the images. */
const Listed = Schema.fromJsonString(
  Schema.NonEmptyArray(
    Schema.Struct({
      name: Schema.NonEmptyString,
      version: Schema.String,
      identifier: Schema.NullOr(Schema.String),
      text: Schema.NonEmptyString,
      within: Schema.optionalKey(Schema.String),
      inPrograms: Schema.optionalKey(Schema.Boolean),
    }),
  ),
)

export interface ListedPart {
  readonly name: string
  readonly version: string
  readonly licence: string
  /** Where this site serves its licence text. */
  readonly url: string
  /** The part it is built into. */
  readonly within?: string
  /** It ends up in the programs that learners compile. */
  readonly inPrograms?: boolean
}

export interface ImageParts {
  readonly app: ReadonlyArray<ListedPart>
  readonly compiler: ReadonlyArray<ListedPart>
}

export class SiteFiles extends Context.Service<
  SiteFiles,
  {
    /** By file name. Anything not here is a 404. */
    readonly licences: ReadonlyMap<string, string>
    readonly packages: ReadonlyArray<ListedPart>
    /** What the two images of this release contain. Null when the app runs from a checkout, not an image. */
    readonly images: ImageParts | null
  }
>()("infra/SiteFiles") {}

export class SiteFilesInvalid extends Data.TaggedError("SiteFilesInvalid")<{ readonly message: string }> {}

const slug = (text: string) =>
  text
    .replace(/[^\w.]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()

export const SiteFilesFromDisk = (options: {
  readonly licensesDir: string
  readonly clientDir: string
  readonly noticesDir: string
  readonly env: "production" | "development"
}): Layer.Layer<SiteFiles, SiteFilesInvalid> =>
  Layer.effect(
    SiteFiles,
    Effect.try({
      try: () => {
        const licences = new Map(
          licenceTexts.map((name): [string, string] => [name, readFileSync(join(options.licensesDir, name), "utf8")]),
        )
        // Hundreds of parts share a few texts, so each text is kept once.
        const texts = new Map<string, string>()
        const read = (list: string, file: string) => {
          const parts = Schema.decodeUnknownSync(Listed)(readFileSync(file, "utf8"))
          const listed = parts.map(({ name, version, identifier, text, within, inPrograms }): ListedPart => {
            const file = `${[list, within, name, version].flatMap((word) => (word ? [slug(word)] : [])).join("-")}.txt`
            if (licences.has(file)) throw new Error(`two parts have the name ${file}`)
            const kept = texts.get(text) ?? text
            texts.set(text, kept)
            licences.set(file, kept)
            return {
              ...{ name, version, licence: identifier ?? "see its text", url: `/licenses/${file}` },
              ...(within === undefined ? {} : { within }),
              ...(inPrograms === true ? { inPrograms } : {}),
            }
          })
          return { listed, parts }
        }
        const browser = read("browser", join(options.clientDir, "licences.json"))
        const all = browser.parts.map(
          ({ name, version, identifier, text }) => `${name} ${version} (${identifier ?? "see below"})\n\n${text}\n`,
        )
        licences.set(packagesText, all.join(`\n${"-".repeat(80)}\n\n`))
        const image = (name: string) => read(name, join(options.noticesDir, `${name}.json`)).listed
        const none = options.env === "development" && !existsSync(options.noticesDir)
        return SiteFiles.of({
          licences,
          packages: browser.listed,
          images: none ? null : { app: image("app"), compiler: image("compiler") },
        })
      },
      catch: (cause) => new SiteFilesInvalid({ message: `LICENSES_DIR, CLIENT_DIR or NOTICES_DIR: ${String(cause)}` }),
    }),
  )
