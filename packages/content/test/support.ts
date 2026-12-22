/**
 * Fixture courses. One small valid course as a map of files; each test replaces, adds or removes
 * a few of them and says exactly what must be reported. This file is the only one in the package
 * that knows a technology.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { rust } from "@workspace/tech-rust"
import { Effect, Layer } from "effect"
import { afterEach } from "vitest"
import { runCli } from "../src/cli.ts"
import { compileCourses } from "../src/compile.ts"
import { formatProblem } from "../src/problem.ts"
import { UpstreamFetch } from "../src/upstream.ts"

export const technologies = [rust]
export { rust }

export const courseDir = "rust/demo"
export const lessonDir = `${courseDir}/01-basics/01-hello`
export const commit = "1d2c86af6591a2bc57aaabae8c193b686519344d"

/** A file's text, raw bytes, or null to leave it out. */
export type Files = Readonly<Record<string, string | Uint8Array | null>>

const header = (kind: string, rest: string) => `// Copyright 2024 Google LLC
// SPDX-License-Identifier: Apache-2.0
// ${kind} from Comprehensive Rust (src/types-and-values/hello-world.md)${rest}`

export const adaptedBlock = `\`\`\`rust,editable
# ${header("Unmodified", ".").replaceAll("\n", "\n# ")}
#
fn main() {
    println!("Hello 🌍!");
}
\`\`\`
`

export const exercise = (directory: string, id: string): Files => ({
  [`${directory}/step.yaml`]: `id: ${id}\nkind: exercise\ntitle: Print ${id}\n`,
  [`${directory}/instructions.md`]: `Print ${id}.\n`,
  [`${directory}/starter/main.rs`]: "fn main() {}\n",
  [`${directory}/solution/main.rs`]: `fn main() {\n    println!("${id}");\n}\n`,
  [`${directory}/checks/prints.out`]: `---\ntitle: main prints ${id}\n---\n${id}\n`,
})

export const courseYaml = `id: demo
technology: rust
title: Demo
version: 0.1.0
summary: summary.md
attribution:
  source:
    title: Comprehensive Rust
    url: https://github.com/google/comprehensive-rust
    commit: ${commit}
  prose: CC-BY-4.0
  code: Apache-2.0
  creator: Google LLC and the Comprehensive Rust contributors
  changes: Selected a page and added exercises.
`

export const lessonYaml = `id: hello
title: Hello
minutes: 15
objectives:
  - Print a line
adaptedFrom:
  - path: src/types-and-values/hello-world.md
    copyright: Copyright 2024 Google LLC
    license: CC-BY-4.0
    steps: [intro]
    changes: Shortened.
`

export const quizYaml = `id: check-up
kind: quiz
title: Check up
questions:
  - id: macro
    type: single-choice
    prompt: What does the \`!\` mean?
    options:
      - id: a
        text: A macro
      - id: b
        text: A function
        feedback: Look again.
    answer: a
    explanation: It is a macro.
`

export const baseCourse: Files = {
  [`${courseDir}/course.yaml`]: courseYaml,
  [`${courseDir}/summary.md`]: "A demo course.\n",
  [`${courseDir}/01-basics/module.yaml`]: "id: basics\ntitle: Basics\nsummary: The start.\n",
  [`${lessonDir}/lesson.yaml`]: lessonYaml,
  [`${lessonDir}/01-intro.md`]: `---\nid: intro\nkind: explainer\ntitle: Intro\n---\n\n${adaptedBlock}`,
  ...exercise(`${lessonDir}/02-first`, "first"),
  ...exercise(`${lessonDir}/03-second`, "second"),
  [`${lessonDir}/04-check-up.yaml`]: quizYaml,
}

const made: Array<string> = []
afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true })
})

export const temporaryDirectory = (): string => {
  const directory = mkdtempSync(join(tmpdir(), "content-test-"))
  made.push(directory)
  return directory
}

export const write = (root: string, files: Files) => {
  for (const [path, content] of Object.entries(files)) {
    if (content === null) continue
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
}

/** A repository with a `courses/` directory holding the base course as changed. */
export const repository = (changes: Files = {}): string => {
  const root = temporaryDirectory()
  write(join(root, "courses"), { ...baseCourse, ...changes })
  return root
}

export const compileAt = (root: string) => compileCourses({ root: join(root, "courses"), technologies })

/** The report `validate` would print, one line per problem. */
export const problemsOf = (changes: Files) =>
  Effect.map(compileAt(repository(changes)), ({ problems }) => problems.map(formatProblem))

/** Upstream pages by URL. Anything not recorded is a 404. */
export const recorded = (pages: Readonly<Record<string, string>>) =>
  Layer.succeed(
    UpstreamFetch,
    UpstreamFetch.of({
      get: (url) => {
        const text = pages[url]
        return Effect.succeed(text === undefined ? { status: 404, text: "" } : { status: 200, text })
      },
    }),
  )

export const cli = (root: string, argv: ReadonlyArray<string>, pages: Readonly<Record<string, string>> = {}) =>
  Effect.suspend(() => {
    const out: Array<string> = []
    const err: Array<string> = []
    return runCli(argv, {
      technologies,
      cwd: root,
      write: (stream, text) => (stream === "stdout" ? out : err).push(text),
      noticeFooter: "Software\n--------\n\nSee /credits.",
      sandbox: null,
    }).pipe(
      Effect.map((code) => ({ code, stdout: out.join("\n"), stderr: err.join("\n") })),
      Effect.provide(recorded(pages)),
    )
  })
