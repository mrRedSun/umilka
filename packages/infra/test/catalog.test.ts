import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Courses } from "@workspace/app"
import { CourseId, FilePath, type Technology, TechnologyId } from "@workspace/domain"
import { Effect, Result } from "effect"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { CatalogFromBundles } from "../src/index.ts"

const technology: Technology = {
  id: TechnologyId.make("rust"),
  displayName: "Rust",
  source: { entry: FilePath.make("main.rs"), allowedPath: /./, maxFiles: 1, maxTotalBytes: 1 },
  fence: { languages: [], parse: () => Result.fail("unused") },
  harness: {
    version: "1",
    parseCheck: () => Result.fail({ message: "unused", line: null }),
    planRun: () => Result.fail("unused"),
    planCheck: () => Result.fail("unused"),
    programArgv: [],
    tests: undefined,
    grade: () => "failed",
    explain: () => ({ message: null, stderr: "" }),
  },
  compile: undefined,
}

const step = (id: string, body: ReadonlyArray<unknown> = []) => ({ _tag: "explainer", id, title: id, body })
const bundle = (id: string, steps: ReadonlyArray<unknown> = [step("one")], change: object = {}) => ({
  format: 1,
  digest: "a".repeat(64),
  course: {
    id,
    technology: "rust",
    title: id,
    version: "0.1.0",
    summary: [],
    attribution: null,
    modules: [
      {
        id: "m",
        title: "M",
        summary: "",
        lessons: [{ id: "l", title: "L", minutes: 10, objectives: [], adaptedFrom: [], original: true, steps }],
      },
    ],
    ...change,
  },
})

let directory: string
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "catalog-"))
  mkdirSync(join(directory, "assets"))
})
afterEach(() => rmSync(directory, { recursive: true, force: true }))

const write = (name: string, value: unknown) => writeFileSync(join(directory, name), JSON.stringify(value))
const boot = () =>
  Effect.runPromise(
    Effect.result(Effect.provide(Courses.use(Effect.succeed), CatalogFromBundles(directory, [technology]))),
  )
const refusal = async (): Promise<string> => {
  const result = await boot()
  return Result.isFailure(result) ? result.failure.message : "booted"
}

describe("CatalogFromBundles", () => {
  it("reads every bundle and its diagrams", async () => {
    const asset = `${"0".repeat(16)}.svg`
    write("a.json", bundle("a", [step("one", [{ _tag: "Diagram", asset, alt: "x", width: 1, height: 1 }])]))
    write("b.json", bundle("b"))
    writeFileSync(join(directory, "assets", asset), "<svg/>")
    const { catalog, diagrams } = Result.getOrThrow(await boot())
    expect([...catalog.keys()]).toEqual(["a", "b"])
    expect(catalog.get(CourseId.make("a"))?.order).toEqual(["one"])
    expect(diagrams.get(asset)).toBe("<svg/>")
  })

  it("does not start without courses or without its directory", async () => {
    expect(await refusal()).toContain("no course bundles")
    rmSync(directory, { recursive: true })
    expect(await refusal()).toContain(directory)
  })

  it.each([
    ["is not JSON", "{", "a.json"],
    ["has a newer format", { ...bundle("a"), format: 2 }, "format"],
    ["has a field the schema does not know", bundle("a", undefined, { extra: 1 }), "extra"],
    ["teaches an unknown technology", bundle("a", undefined, { technology: "cobol" }), "cobol is not registered"],
    ["uses a step id twice", bundle("a", [step("one"), step("one")]), "used twice"],
    [
      "shows a diagram that is not there",
      bundle("a", [
        step("one", [
          {
            _tag: "Callout",
            tone: "note",
            children: [{ _tag: "Diagram", asset: `${"1".repeat(16)}.svg`, alt: "x", width: 1, height: 1 }],
          },
        ]),
      ]),
      "is missing",
    ],
  ])("does not start on a bundle that %s", async (_name, content, message) => {
    write("good.json", bundle("good"))
    writeFileSync(join(directory, "a.json"), typeof content === "string" ? content : JSON.stringify(content))
    expect(await refusal()).toContain(message)
  })

  it("does not start when two bundles are the same course", async () => {
    write("a.json", bundle("a"))
    write("copy.json", bundle("a"))
    expect(await refusal()).toContain("already has the course a")
  })
})
