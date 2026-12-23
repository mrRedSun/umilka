/**
 * Texts the licences oblige us to ship, read once at boot. A missing one stops the boot: serving
 * the material without its licence is the one thing this app must not do by accident.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { Context, Data, Effect, Layer, Schema } from "effect"

/** File names in LICENSES/, and what each covers. */
const licenceTexts = ["Apache-2.0.txt", "CC-BY-4.0.txt", "OFL-1.1.txt"] as const
/** The licence of every npm package in the browser bundle, as one text. */
const packagesText = "browser-packages.txt"

const Bundled = Schema.fromJsonString(
  Schema.NonEmptyArray(
    Schema.Struct({
      name: Schema.NonEmptyString,
      version: Schema.String,
      identifier: Schema.NullOr(Schema.String),
      text: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
)

export interface BundledPackage {
  readonly name: string
  readonly version: string
  readonly licence: string
}

export class SiteFiles extends Context.Service<
  SiteFiles,
  {
    /** By file name. Anything not here is a 404. */
    readonly licences: ReadonlyMap<string, string>
    readonly packages: ReadonlyArray<BundledPackage>
  }
>()("infra/SiteFiles") {}

export class SiteFilesInvalid extends Data.TaggedError("SiteFilesInvalid")<{ readonly message: string }> {}

export const SiteFilesFromDisk = (options: {
  readonly licensesDir: string
  readonly clientDir: string
}): Layer.Layer<SiteFiles, SiteFilesInvalid> =>
  Layer.effect(
    SiteFiles,
    Effect.try({
      try: () => {
        const bundled = Schema.decodeUnknownSync(Bundled)(
          readFileSync(join(options.clientDir, "licences.json"), "utf8"),
        )
        const texts = licenceTexts.map((name): [string, string] => [
          name,
          readFileSync(join(options.licensesDir, name), "utf8"),
        ])
        const all = bundled.map(
          ({ name, version, identifier, text }) =>
            `${name} ${version} (${identifier ?? "see below"})\n\n${text ?? "No licence text in the package."}\n`,
        )
        return SiteFiles.of({
          licences: new Map([...texts, [packagesText, all.join(`\n${"-".repeat(80)}\n\n`)]]),
          packages: bundled.map(({ name, version, identifier }) => ({
            name,
            version,
            licence: identifier ?? "see its text",
          })),
        })
      },
      catch: (cause) => new SiteFilesInvalid({ message: `LICENSES_DIR or CLIENT_DIR: ${String(cause)}` }),
    }),
  )
