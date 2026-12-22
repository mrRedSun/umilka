/**
 * The three on-disk shapes of a step, turned into one object (docs/COURSE-FORMAT.md, "Steps").
 * This file knows no step kinds: a new kind needs no change here. It remembers where every key
 * came from, so a problem found later can name the file and line.
 */
import { child, type Directory, listDirectory, readText } from "./files.ts"
import { error, type Location, type Report } from "./problem.ts"
import { parseYaml, type YamlFile } from "./yaml.ts"

/** Where one key of a raw step came from. */
type Origin =
  | { readonly _tag: "Yaml" }
  /** The body after the front matter of a .md step. */
  | { readonly _tag: "Body"; readonly offset: number }
  | { readonly _tag: "File"; readonly path: string }
  | { readonly _tag: "Directory"; readonly path: string }

/** A string an author wrote, with the way back to its lines. */
export interface AuthoredText {
  readonly text: string
  /** `line` is counted from the start of `text`. */
  readonly locate: (line: number) => Location
}

/** A file in a subdirectory of an exercise-like step, such as starter/main.rs. */
export interface StepFile {
  readonly path: string
  /** The subdirectory, such as "starter". */
  readonly directory: string
  readonly name: string
  readonly text: string
}

export type OriginKind = "yaml" | "file" | "directory"

export interface RawStep {
  /** The step's file or directory, repo-relative. */
  readonly path: string
  readonly fields: Readonly<Record<string, unknown>>
  readonly texts: ReadonlyArray<AuthoredText>
  readonly files: ReadonlyArray<StepFile>
  /** Where a problem at `keys` inside `fields` belongs. */
  readonly locate: (keys: ReadonlyArray<PropertyKey>, line?: number) => Location
  readonly originOf: (key: PropertyKey | undefined) => OriginKind
}

const located = (path: string, line: number | undefined): Location => (line === undefined ? { path } : { path, line })

/** Every string in a YAML value, with the keys that lead to it. */
const stringsIn = (
  value: unknown,
  keys: ReadonlyArray<PropertyKey>,
): ReadonlyArray<{ readonly text: string; readonly keys: ReadonlyArray<PropertyKey> }> => {
  if (typeof value === "string") return [{ text: value, keys }]
  if (Array.isArray(value)) return value.flatMap((item, index) => stringsIn(item, [...keys, index]))
  if (typeof value !== "object" || value === null) return []
  return Object.entries(value).flatMap(([key, item]) => stringsIn(item, [...keys, key]))
}

interface Parts {
  readonly path: string
  /** The file the YAML keys are in. */
  readonly yamlPath: string
  readonly yaml: YamlFile
  readonly origins: ReadonlyMap<string, Origin>
  readonly extra: Readonly<Record<string, unknown>>
  readonly files: ReadonlyArray<StepFile>
}

const assemble = ({ path, yamlPath, yaml, origins, extra, files }: Parts, report: Report): RawStep | null => {
  const { kind, ...rest } = yaml.value
  if (Object.hasOwn(yaml.value, "_tag")) {
    report(error({ path: yamlPath, line: yaml.lineAt(["_tag"]) }, "unknown key `_tag`: use `kind`"))
    return null
  }
  const fields: Record<string, unknown> = { ...rest, ...extra, ...(kind === undefined ? {} : { _tag: kind }) }

  const locate: RawStep["locate"] = (keys, line) => {
    const [head, second, ...others] = keys
    const origin = head === undefined ? undefined : origins.get(String(head))
    if (head === undefined) return { path }
    switch (origin?._tag) {
      case "Body":
        return { path: yamlPath, line: origin.offset + (line ?? 1) }
      case "File":
        return located(origin.path, line)
      case "Directory": {
        const name = [second, ...others].join("/")
        const isFile = files.some((file) => file.path === `${String(head)}/${name}`)
        return isFile ? located(`${origin.path}/${name}`, line) : { path: origin.path }
      }
      default:
        return { path: yamlPath, line: yaml.lineAt(head === "_tag" ? ["kind"] : keys, line) }
    }
  }

  const fromYaml = stringsIn(rest, []).map(
    ({ text, keys }): AuthoredText => ({ text, locate: (line) => locate(keys, line) }),
  )
  const fromFiles = [...origins.keys()].flatMap((key): ReadonlyArray<AuthoredText> => {
    const text = fields[key]
    if (typeof text !== "string") return []
    return [{ text, locate: (line) => locate([key], line) }]
  })
  const fromDirectories = files.map(
    (file): AuthoredText => ({ text: file.text, locate: (line) => ({ path: `${path}/${file.path}`, line }) }),
  )

  return {
    path,
    fields,
    files,
    texts: [...fromYaml, ...fromFiles, ...fromDirectories],
    locate,
    originOf: (key) => {
      const tag = key === undefined ? undefined : origins.get(String(key))?._tag
      return tag === "Directory" ? "directory" : tag === "File" || tag === "Body" ? "file" : "yaml"
    },
  }
}

/** `NN-slug.md`: front matter keys, plus `body`. */
const markdownStep = (file: Directory, report: Report): RawStep | null => {
  const text = readText(file, report)
  if (text === null) return null
  const match = /^---\n([\s\S]*?\n)??---(?:\n|$)/.exec(text)
  if (match === null) {
    report(error({ path: file.path, line: 1 }, "start with front matter: id, kind and title between two `---` lines"))
    return null
  }
  const yaml = parseYaml(match[1] ?? "", file.path, report, 2)
  if (yaml === null) return null
  if (Object.hasOwn(yaml.value, "body")) {
    const at = { path: file.path, line: yaml.lineAt(["body"]) }
    report(error(at, "`body` is the Markdown after the front matter: remove the key"))
    return null
  }
  const offset = match[0].split("\n").length - 1
  const body = text.slice(match[0].length)
  const extra = { body }
  const origins = new Map<string, Origin>([["body", { _tag: "Body", offset }]])
  const step = assemble({ path: file.path, yamlPath: file.path, yaml, origins, extra, files: [] }, report)
  if (step === null) return null
  const bodyText: AuthoredText = { text: body, locate: (line) => ({ path: file.path, line: offset + line }) }
  return { ...step, texts: [...step.texts.filter((entry) => entry.text !== body), bodyText] }
}

/** `NN-slug.yaml`: the YAML keys. */
const yamlStep = (file: Directory, report: Report): RawStep | null => {
  const text = readText(file, report)
  if (text === null) return null
  const yaml = parseYaml(text, file.path, report)
  return (
    yaml && assemble({ path: file.path, yamlPath: file.path, yaml, origins: new Map(), extra: {}, files: [] }, report)
  )
}

/** Every file below `directory`, named by its path from there. A refused file has no text. */
const readTree = (directory: Directory, prefix: string, report: Report): ReadonlyArray<[string, string | null]> =>
  listDirectory(directory, report).flatMap((entry): ReadonlyArray<[string, string | null]> => {
    const name = prefix === "" ? entry.name : `${prefix}/${entry.name}`
    if (entry.kind === "directory") return readTree(child(directory, entry.name), name, report)
    return [[name, readText(child(directory, entry.name), report)]]
  })

/**
 * `NN-slug/`: step.yaml, plus one key per top-level `X.md`, plus one key per subdirectory `D/`
 * holding its files by relative path.
 */
const directoryStep = (directory: Directory, report: Report): RawStep | null => {
  const origins = new Map<string, Origin>()
  const extra: Record<string, unknown> = {}
  const files: Array<StepFile> = []
  let yaml: YamlFile | null = null
  let failed = false

  const entries = listDirectory(directory, report)
  if (!entries.some((entry) => entry.name === "step.yaml" && entry.kind === "file")) {
    report(error({ path: directory.path }, "a step directory needs step.yaml with id, kind and title"))
    return null
  }
  const add = (key: string, origin: Origin, value: unknown, path: string) => {
    if (origins.has(key)) {
      report(error({ path }, `this and another entry both set "${key}": remove one`))
      failed = true
    } else {
      origins.set(key, origin)
      extra[key] = value
    }
  }

  for (const entry of entries) {
    const at = child(directory, entry.name)
    if (entry.kind === "directory") {
      const tree = readTree(at, "", report).flatMap(([name, text]): ReadonlyArray<[string, string]> => {
        // Compiling the step without it would report it a second time, as missing.
        if (text === null) failed = true
        return text === null ? [] : [[name, text]]
      })
      add(entry.name, { _tag: "Directory", path: at.path }, Object.fromEntries(tree), at.path)
      for (const [name, text] of tree) files.push({ path: `${entry.name}/${name}`, directory: entry.name, name, text })
    } else if (entry.name === "step.yaml") {
      const text = readText(at, report)
      yaml = text === null ? null : parseYaml(text, at.path, report)
      failed ||= yaml === null
    } else if (entry.name.endsWith(".md")) {
      const text = readText(at, report)
      if (text === null) failed = true
      else add(entry.name.slice(0, -".md".length), { _tag: "File", path: at.path }, text, at.path)
    } else {
      report(error({ path: at.path }, "unknown file: a step directory holds step.yaml, *.md and directories"))
    }
  }
  if (yaml === null || failed) return null

  const yamlPath = `${directory.path}/step.yaml`
  for (const key of origins.keys()) {
    if (!Object.hasOwn(yaml.value, key)) continue
    report(error({ path: yamlPath, line: yaml.lineAt([key]) }, `"${key}" is also a file or directory: keep one`))
    return null
  }
  return assemble({ path: directory.path, yamlPath, yaml, origins, extra, files }, report)
}

export const normalizeStep = (at: Directory, kind: "file" | "directory", report: Report): RawStep | null => {
  if (kind === "directory") return directoryStep(at, report)
  return at.path.endsWith(".md") ? markdownStep(at, report) : yamlStep(at, report)
}
