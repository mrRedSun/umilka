/** `content upstream`, offline, against pages recorded from the pinned commit. */
import { cpSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { runCli } from "../src/cli.ts"
import { UpstreamFetch, UpstreamUnreachable } from "../src/upstream.ts"
import {
  adaptedBlock,
  cli,
  commit,
  courseDir,
  courseYaml,
  type Files,
  lessonDir,
  lessonYaml,
  repository,
  technologies,
  temporaryDirectory,
} from "./support.ts"

const base = `https://raw.githubusercontent.com/google/comprehensive-rust/${commit}`
const fixtures = fileURLToPath(new URL("fixtures/upstream", import.meta.url))
const pages: Readonly<Record<string, string>> = Object.fromEntries(
  readdirSync(join(fixtures, "src"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return [`${base}/${path.slice(fixtures.length + 1)}`, readFileSync(path, "utf8")]
    }),
)

const lesson = `courses/${lessonDir}`
const intro = `${lesson}/01-intro.md`
const page = "src/types-and-values/hello-world.md"
const explainer = (body: string): Files => ({
  [`${lessonDir}/01-intro.md`]: `---\nid: intro\nkind: explainer\ntitle: Intro\n---\n\n${body}`,
})
const block = (from: string, to: string) => explainer(adaptedBlock.replace(from, to))
const entry = (from: string, to: string): Files => ({ [`${lessonDir}/lesson.yaml`]: lessonYaml.replace(from, to) })

const cases: ReadonlyArray<readonly [string, Files, string]> = [
  [
    "a path that does not exist",
    { ...explainer("No code.\n"), ...entry(page, "src/types-and-values/nothing.md") },
    `${lesson}/lesson.yaml:7: error: src/types-and-values/nothing.md does not exist at the pinned commit`,
  ],
  [
    "another copyright line",
    entry("Copyright 2024 Google LLC", "Copyright 2023 Google LLC"),
    `${lesson}/lesson.yaml:7: error: ${page} says "Copyright 2024 Google LLC": copy that into copyright`,
  ],
  ["another licence", entry("license: CC-BY-4.0", "license: MIT"), `${page} is CC-BY-4.0, not MIT`],
  [
    "an Unmodified block that differs",
    block("Hello 🌍!", "Hello!"),
    `${intro}:7: error: the notice says Unmodified, but this differs from ${page}`,
  ],
  [
    "a Modified notice on unchanged code",
    block(
      "Unmodified from Comprehensive Rust (src/types-and-values/hello-world.md).",
      `Modified from Comprehensive Rust (${page}): nothing`,
    ),
    `${intro}:7: error: this code is byte-equal to ${page}: the notice must say "Unmodified"`,
  ],
  [
    "another licence header",
    block("Copyright 2024", "Copyright 2020"),
    `${intro}:7: error: the licence header differs from the one in ${page}`,
  ],
]

describe("upstream", () => {
  it.effect("passes the sample course and prints what each Modified notice stands for", () =>
    Effect.gen(function* () {
      const root = temporaryDirectory()
      cpSync(fileURLToPath(new URL("../../../courses", import.meta.url)), join(root, "courses"), { recursive: true })
      const result = yield* cli(root, ["upstream"], pages)
      expect(result.stderr).toBe("")
      expect(result.code).toBe(0)
      expect(result.stdout).toContain("ok: 75 upstream files read, 135 pieces of code with a notice checked")
      expect(result.stdout).toContain("- fn interproduct(a: i32, b: i32, c: i32) -> i32 {\n+ fn interproduct(a: i16")
    }),
  )

  it.effect.each(cases)("reports %s", ([, changes, expected]) =>
    Effect.gen(function* () {
      const result = yield* cli(repository(changes), ["upstream"], pages)
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(expected)
      expect(result.stderr).toContain("1 error, 0 warnings")
    }),
  )

  it.effect("compares the header of a source file credited directly", () =>
    Effect.gen(function* () {
      const source = "src/types-and-values/exercise.rs"
      const changes = {
        ...explainer("No code.\n"),
        ...{ [`${lessonDir}/lesson.yaml`]: lessonYaml.replace(page, source).replace("CC-BY-4.0", "Apache-2.0") },
      }
      const result = yield* cli(repository(changes), ["upstream"], pages)
      expect(result.stderr).toContain(`${source} says "Copyright 2023 Google LLC": copy that into copyright`)
      expect(result.stderr).toContain("1 error, 0 warnings")
    }),
  )

  it.effect("applies the README rule to a page without a header", () =>
    Effect.gen(function* () {
      const headerless = { ...pages, [`${base}/${page}`]: "# Hello\n" }
      const root = repository({ ...explainer("No code.\n"), ...entry("license: CC-BY-4.0", "license: Apache-2.0") })
      const result = yield* cli(root, ["upstream"], headerless)
      expect(result.stderr).toContain(`${page} has no header, so the README applies: license must be CC-BY-4.0`)
    }),
  )

  it.effect("refuses a notice naming a file without upstream code", () =>
    Effect.gen(function* () {
      const result = yield* cli(repository(), ["upstream"], { ...pages, [`${base}/${page}`]: "# Hello\n" })
      expect(result.stderr).toContain(`${page} has no code with an upstream header`)
    }),
  )

  it.effect("fails, and says why, when upstream cannot be reached or answers badly", () =>
    Effect.gen(function* () {
      for (const [fetched, message] of [
        [Effect.fail(new UpstreamUnreachable({ detail: "getaddrinfo ENOTFOUND" })), "getaddrinfo ENOTFOUND"],
        [Effect.succeed({ status: 503, text: "" }), "HTTP 503"],
      ] as const) {
        const errors: Array<string> = []
        const code = yield* runCli(["upstream"], {
          technologies,
          cwd: repository(),
          write: (stream, text) => stream === "stderr" && errors.push(text),
          noticeFooter: "",
          sandbox: null,
        }).pipe(Effect.provide(Layer.succeed(UpstreamFetch, UpstreamFetch.of({ get: () => fetched }))))
        expect(code).toBe(1)
        expect(errors.join("\n")).toContain(`could not fetch ${base}/${page}: ${message}`)
      }
    }),
  )

  it.effect("checks only sources on GitHub", () =>
    Effect.gen(function* () {
      const other = courseYaml.replace("github.com/google", "example.com/google")
      const result = yield* cli(repository({ [`${courseDir}/course.yaml`]: other }), ["upstream"], pages)
      expect(result.stderr).toContain("upstream can only check a source on https://github.com/<owner>/<repo>")
    }),
  )
})
