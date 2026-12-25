/**
 * Reads CATALOG_DIR (written by `content build`): one bundle per course and the diagrams. Any
 * problem fails the boot, so the server never offers a course it could not read in full.
 */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Courses, Technologies } from "@workspace/app"
import {
  CourseBundle,
  type CourseId,
  type CourseIndex,
  type Digest,
  indexCourse,
  type Technology,
} from "@workspace/domain"
import { Data, Effect, Layer, Option, Result, Schema } from "effect"

export class CatalogInvalid extends Data.TaggedError("CatalogInvalid")<{ readonly message: string }> {}

const decodeBundle = Schema.decodeUnknownResult(Schema.fromJsonString(CourseBundle), { onExcessProperty: "error" })

/** Every diagram a bundle shows, wherever it is. */
const diagramsIn = (value: unknown): ReadonlyArray<string> => {
  if (typeof value !== "object" || value === null) return []
  const own = "_tag" in value && value._tag === "Diagram" && "asset" in value ? [String(value.asset)] : []
  return [...own, ...Object.values(value).flatMap(diagramsIn)]
}

const read = (directory: string, technologies: ReadonlyArray<Technology>) => {
  const catalog = new Map<CourseId, CourseIndex>()
  const digests = new Map<CourseId, Digest>()
  const diagrams = new Map<string, string>()
  const problems: Array<string> = []

  const assets = join(directory, "assets")
  for (const name of readdirSync(assets)) diagrams.set(name, readFileSync(join(assets, name), "utf8"))

  const names = readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
  if (names.length === 0) problems.push("there are no course bundles: run `pnpm content build --out <dir>`")

  for (const name of names) {
    const bundle = decodeBundle(readFileSync(join(directory, name), "utf8"))
    if (Result.isFailure(bundle)) {
      problems.push(`${name}: ${bundle.failure.message}`)
      continue
    }
    const { course, digest } = bundle.success
    if (!technologies.some(({ id }) => id === course.technology)) {
      problems.push(`${name}: the technology ${course.technology} is not registered`)
    }
    if (catalog.has(course.id)) problems.push(`${name}: another bundle already has the course ${course.id}`)
    const missing = diagramsIn(course).filter((asset) => !diagrams.has(asset))
    problems.push(...missing.map((asset) => `${name}: the diagram ${asset} is missing`))
    Result.match(indexCourse(course), {
      onFailure: (found) => {
        problems.push(...found.map(({ path, message }) => `${name}: ${path}: ${message}`))
      },
      onSuccess: (index) => {
        catalog.set(course.id, index)
        digests.set(course.id, digest)
      },
    })
  }
  return { catalog, digests, diagrams, problems }
}

export const CatalogFromBundles = (
  directory: string,
  technologies: ReadonlyArray<Technology>,
): Layer.Layer<Courses, CatalogInvalid> =>
  Layer.effect(
    Courses,
    Effect.gen(function* () {
      const { catalog, digests, diagrams, problems } = yield* Effect.try({
        try: () => read(directory, technologies),
        catch: (cause) => new CatalogInvalid({ message: `CATALOG_DIR ${directory}: ${String(cause)}` }),
      })
      if (problems.length > 0) return yield* new CatalogInvalid({ message: problems.join("\n") })
      return { catalog, digests, diagrams }
    }),
  )

export const TechnologiesStatic = (technologies: ReadonlyArray<Technology>): Layer.Layer<Technologies> =>
  Layer.succeed(Technologies, {
    get: (id) => Option.fromNullishOr(technologies.find((technology) => technology.id === id)),
  })
