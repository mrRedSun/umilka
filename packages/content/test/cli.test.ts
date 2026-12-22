/** The commands, run as an author runs them, and the determinism of what `build` writes. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import { CourseBundle } from "@workspace/domain"
import { Effect, Schema } from "effect"
import { titleOf } from "../src/scaffold.ts"
import { cli, courseDir, exercise, type Files, lessonDir, repository, temporaryDirectory, write } from "./support.ts"

const lesson = `courses/${lessonDir}`
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8")

/** A locked repository whose NOTICE is current. */
const ready = (changes: Files = {}) =>
  Effect.gen(function* () {
    const root = repository(changes)
    expect(yield* cli(root, ["lock"])).toMatchObject({ code: 0 })
    expect(yield* cli(root, ["notice"])).toMatchObject({ code: 0 })
    return root
  })

const tree = (directory: string): ReadonlyArray<string> =>
  (readdirSync(directory, { recursive: true }) as Array<string>)
    .filter((path) => statSync(join(directory, path)).isFile())
    .sort()

const diagram = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3"/></svg>\n'
const withDiagram: Files = {
  [`${courseDir}/assets/box.svg`]: diagram,
  [`${lessonDir}/02-first/instructions.md`]: '::diagram{src="box.svg" alt="A box"}\n',
}

const warned: Files = { [`${lessonDir}/05-end.md`]: "---\nid: end\nkind: explainer\ntitle: End\n---\n\nDone.\n" }

describe("content CLI", () => {
  it.effect("validate passes a clean course and fails on warnings only when denied", () =>
    Effect.gen(function* () {
      expect(yield* cli(repository(), ["validate"])).toEqual({
        code: 0,
        stdout: "ok: 1 course, 1 lesson, 4 steps",
        stderr: "",
      })
      const root = repository(warned)
      const report = `${lesson}/05-end.md: warning: the lesson ends with an explainer: end it with an exercise or a quiz`
      expect(yield* cli(root, ["validate"])).toMatchObject({ code: 0, stderr: `${report}\n0 errors, 1 warning` })
      expect(yield* cli(root, ["validate", "--deny-warnings"])).toMatchObject({
        code: 1,
        stderr: `${report}\n0 errors, 1 warning (warnings are denied)`,
      })
    }),
  )

  it.effect("lock refuses a removed step until it is retired, and writes nothing", () =>
    Effect.gen(function* () {
      const root = yield* ready()
      const lockPath = `courses/${courseDir}/course.lock.json`
      const before = read(root, lockPath)
      const course = `courses/${courseDir}/course.yaml`
      write(root, { [course]: read(root, course).replace("version: 0.1.0", "version: 1.0.0") })
      write(join(root, lesson), {
        "04-check-up.yaml": read(root, `${lesson}/04-check-up.yaml`).replace("id: check-up", "id: check-two"),
      })
      const refused = yield* cli(root, ["lock"])
      expect(refused.code).toBe(1)
      expect(refused.stderr).toContain('the step "check-up" is gone')
      expect(read(root, lockPath)).toBe(before)
      expect(yield* cli(root, ["lock", "--retire", "nothing"])).toMatchObject({ code: 1 })
      expect(yield* cli(root, ["lock", "--retire", "check-up"])).toMatchObject({
        code: 0,
        stdout: `wrote ${lockPath}: 1 added, 0 changed, 1 retired`,
      })
      expect(yield* cli(root, ["check-lock"])).toMatchObject({ code: 0, stdout: "ok: 1 lock up to date" })
    }),
  )

  it.effect("check-lock names the version to set, at the line of course.yaml", () =>
    Effect.gen(function* () {
      const root = yield* ready()
      write(root, { [`${lesson}/02-first/checks/prints.out`]: "---\ntitle: t\n---\nother\n" })
      const result = yield* cli(root, ["check-lock"])
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(
        `courses/${courseDir}/course.yaml:4: error: steps were added or their checks or answers changed since 0.1.0, a minor change: set version to 0.2.0 or later`,
      )
      expect(result.stderr).toContain(`${lesson}/02-first: error: the fingerprint of "first" changed`)
    }),
  )

  it.effect("a broken lock is refused, never overwritten", () =>
    Effect.gen(function* () {
      const root = repository({ [`${courseDir}/course.lock.json`]: "<<<<<<< ours\n" })
      for (const command of ["lock", "check-lock"]) {
        const result = yield* cli(root, [command])
        expect(result.code).toBe(1)
        expect(result.stderr).toContain("this is not a course lock: restore it from git")
      }
      expect(read(root, `courses/${courseDir}/course.lock.json`)).toBe("<<<<<<< ours\n")
    }),
  )

  it.effect("notice writes NOTICE and --check fails once it is out of date", () =>
    Effect.gen(function* () {
      const root = yield* ready()
      expect(read(root, "NOTICE")).toContain(
        "src/types-and-values/hello-world.md (Copyright 2024 Google LLC, CC-BY-4.0)",
      )
      expect(read(root, "NOTICE")).toMatch(/\nSoftware\n--------\n\nSee \/credits\.\n$/)
      expect(yield* cli(root, ["notice", "--check"])).toMatchObject({ code: 0 })
      write(root, { NOTICE: `${read(root, "NOTICE")}edited\n` })
      expect(yield* cli(root, ["notice", "--check"])).toEqual({
        code: 1,
        stdout: "",
        stderr: "NOTICE: error: out of date: run pnpm content notice and commit the result\n1 error, 0 warnings",
      })
    }),
  )

  it.effect("build writes the same bytes for the same sources, and the server can decode them", () =>
    Effect.gen(function* () {
      const first = yield* ready(withDiagram)
      // The same files created in the opposite order, in another directory.
      const second = temporaryDirectory()
      for (const path of [...tree(first)].reverse()) write(second, { [path]: read(first, path) })
      const [a, b] = [temporaryDirectory(), temporaryDirectory()]
      expect(yield* cli(first, ["build", "--out", a])).toMatchObject({ code: 0 })
      expect(yield* cli(second, ["build", "--out", b])).toMatchObject({ code: 0 })

      expect(tree(a)).toEqual([expect.stringMatching(/^assets\/[0-9a-f]{16}\.svg$/), "demo.json"])
      expect(tree(b)).toEqual(tree(a))
      for (const path of tree(a)) expect(read(b, path), path).toBe(read(a, path))

      const bundle = Schema.decodeUnknownSync(CourseBundle, { onExcessProperty: "error" })(
        JSON.parse(read(a, "demo.json")),
      )
      expect(bundle.course.modules[0].lessons[0].steps.map((step) => step.id)).toEqual([
        "intro",
        "first",
        "second",
        "check-up",
      ])
      write(second, { [`courses/${courseDir}/summary.md`]: "Another summary.\n" })
      const c = temporaryDirectory()
      yield* cli(second, ["build", "--out", c])
      expect(JSON.parse(read(c, "demo.json")).digest).not.toBe(bundle.digest)
    }),
  )

  it.effect("build writes nothing without a current lock, or over old bundles", () =>
    Effect.gen(function* () {
      const unlocked = repository()
      const out = join(temporaryDirectory(), "out")
      expect(yield* cli(unlocked, ["build", "--out", out])).toMatchObject({ code: 1 })
      expect(existsSync(out)).toBe(false)

      const root = yield* ready()
      expect(yield* cli(root, ["build", "--out", out])).toMatchObject({ code: 0 })
      const again = yield* cli(root, ["build", "--out", out])
      expect(again.code).toBe(1)
      expect(again.stderr).toContain("the output directory is not empty")
    }),
  )

  it.effect.each(["explainer", "exercise", "quiz"])("new %s makes a step that validates", (kind) =>
    Effect.gen(function* () {
      const root = repository()
      const result = yield* cli(root, ["new", kind, lesson, "one-more"])
      expect(result).toMatchObject({ code: 0, stderr: "" })
      expect(result.stdout).toContain(`wrote ${lesson}/05-one-more`)
      const checked = yield* cli(root, ["validate"])
      expect(checked.stdout).toBe("ok: 1 course, 1 lesson, 5 steps")
    }),
  )

  it.effect("new refuses a used id, an unknown kind and a directory that is no lesson", () =>
    Effect.gen(function* () {
      const root = repository(exercise(`${lessonDir}/07-gap`, "gap"))
      for (const [argv, message] of [
        [["exercise", lesson, "first"], "already used"],
        [["video", lesson, "x"], "unknown step kind"],
        [["quiz", lesson, "Bad Name"], "not a step id"],
        [["quiz", `courses/${courseDir}`, "x"], "not a lesson directory"],
      ] as const) {
        const result = yield* cli(root, ["new", ...argv])
        expect(result.code).toBe(1)
        expect(result.stderr).toContain(message)
      }
      expect((yield* cli(root, ["new", "explainer", lesson, "after-gap"])).stdout).toContain("08-after-gap.md")
      expect(titleOf("after-gap")).toBe("After gap")
    }),
  )

  it.effect("verify says it is not available, and bad command lines exit with 2", () =>
    Effect.gen(function* () {
      const root = repository()
      const verify = yield* cli(root, ["verify"])
      expect(verify.code).toBe(1)
      expect(verify.stderr).toContain("content verify is not available yet")
      for (const argv of [[], ["bogus"], ["validate", "--nope"], ["validate", "--check"], ["new", "quiz"], ["build"]]) {
        expect((yield* cli(root, argv)).code, argv.join(" ")).toBe(2)
      }
      expect(yield* cli(root, ["help"])).toMatchObject({ code: 0 })
    }),
  )
})
