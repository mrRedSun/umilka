/** Bundles: what the server reads. Equal input gives equal bytes. */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type Course, CourseBundle, canonicalJson, type Digest } from "@workspace/domain"
import { Schema } from "effect"

export interface Bundled {
  readonly course: Course
  readonly digest: Digest
  readonly assets: ReadonlyMap<string, string>
}

/** The bytes of one bundle, checked to decode with the schema the server uses. */
export const serializeBundle = ({ course, digest }: Bundled): string => {
  const encoded = Schema.encodeSync(CourseBundle)({ format: 1, course, digest })
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: whatever `JSON.parse` returns is JSON
  const json = JSON.parse(JSON.stringify(encoded)) as Schema.Json
  const text = `${canonicalJson(json)}\n`
  Schema.decodeUnknownSync(CourseBundle, { onExcessProperty: "error" })(JSON.parse(text))
  return text
}

/** Whether something is already in `out`: old bundles must not survive into a new catalog. */
export const isOccupied = (out: string): boolean => {
  try {
    return readdirSync(out).length > 0
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") return false
    throw cause
  }
}

/** Writes `<out>/<course id>.json` per course and the diagrams they show to `<out>/assets/`. */
export const writeBundles = (out: string, courses: ReadonlyArray<Bundled>): ReadonlyArray<string> => {
  const files = new Map<string, string>()
  for (const bundled of courses) {
    files.set(`${bundled.course.id}.json`, serializeBundle(bundled))
    for (const [name, svg] of bundled.assets) files.set(`assets/${name}`, svg)
  }
  mkdirSync(join(out, "assets"), { recursive: true })
  const names = [...files.keys()].sort()
  for (const name of names) writeFileSync(join(out, name), files.get(name) ?? "", { flag: "wx" })
  return names
}
