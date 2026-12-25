/** `content verify` as an author runs it: the real course, the real compiler, the Node executor. */
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { runCli, UpstreamFetchLive } from "@workspace/content"
import { rust } from "@workspace/tech-rust"
import { Effect, Redacted } from "effect"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { type Sandbox, startSandbox } from "../support/sandbox.ts"

const repository = fileURLToPath(new URL("../..", import.meta.url))
const lesson = "rust/rust-fundamentals/01-basics/03-arithmetic-and-fibonacci"

let sandbox: Sandbox
let copy = ""
beforeAll(async () => {
  copy = await mkdtemp(join(tmpdir(), "content-verify-"))
  sandbox = await startSandbox()
})
afterAll(async () => {
  await rm(copy, { recursive: true, force: true })
  await sandbox?.stop()
})

const verify = async (cwd: string) => {
  const lines: Array<string> = []
  const { url, token } = sandbox
  const code = await Effect.runPromise(
    runCli(["verify"], {
      technologies: [rust],
      cwd,
      write: (_stream, text) => lines.push(text),
      noticeFooter: "",
      sandbox: { url, token: Redacted.make(token) },
    }).pipe(Effect.provide(UpstreamFetchLive)),
  )
  return { code, output: lines.join("\n") }
}

/**
 * Leaves only the lessons that a case edits, so that a case costs the same however large the
 * course grows. These run beside the other sandbox suites, whose time limits feel the load.
 */
const keepOnly = async (root: string, paths: ReadonlyArray<string>) => {
  const lessons = new Set(paths.map((path) => path.split("/").slice(0, 4).join("/")))
  const modules = new Set([...lessons].map((lesson) => lesson.split("/").slice(0, 3).join("/")))
  const courses = new Set([...modules].map((module) => module.split("/").slice(0, 2).join("/")))
  const numbered = async (dir: string) =>
    (await readdir(join(root, "courses", dir), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && /^\d+-/.test(entry.name))
      .map((entry) => `${dir}/${entry.name}`)
  for (const course of courses) {
    for (const module of await numbered(course)) {
      if (!modules.has(module)) await rm(join(root, "courses", module), { recursive: true })
      else
        for (const lesson of await numbered(module)) {
          if (!lessons.has(lesson)) await rm(join(root, "courses", lesson), { recursive: true })
        }
    }
  }
}

/** The course with some files edited, one directory per case. */
const verifyEdited = async (name: string, edits: Readonly<Record<string, (text: string) => string>>) => {
  const root = join(copy, name)
  await cp(join(repository, "courses"), join(root, "courses"), { recursive: true })
  await keepOnly(root, Object.keys(edits))
  for (const [path, edit] of Object.entries(edits)) {
    const file = join(root, "courses", path)
    const before = await readFile(file, "utf8")
    const after = edit(before)
    expect(after, `${path} was edited`).not.toBe(before)
    await writeFile(file, after)
  }
  return verify(root)
}

describe("content verify", () => {
  // This compiles and runs every program in the committed courses, so it takes longer as they grow:
  // about 38 seconds in CI for 71 steps, and more than 40 for 106.
  it("accepts the committed courses", async () => {
    expect(await verify(repository)).toEqual({
      code: 0,
      output: expect.stringMatching(/^ok: all author code behaves as the content says/),
    })
  }, 180_000)

  it("accepts the iterative Fibonacci that notes.md tells the learner to try", async () => {
    const iterative = (text: string) =>
      text.replace(
        /fn fib[\s\S]*?\n}\n/,
        "fn fib(n: u32) -> u32 {\n    let mut a = 0;\n    let mut b = 1;\n    for _ in 0..n {\n        let next = a + b;\n        a = b;\n        b = next;\n    }\n    return a;\n}\n",
      )
    expect(await verifyEdited("iterative", { [`${lesson}/05-fibonacci/solution/main.rs`]: iterative })).toMatchObject({
      code: 0,
    })
  })

  it("finds every sort of wrong content, and names the file and the line", async () => {
    const { code, output } = await verifyEdited("wrong", {
      [`${lesson}/01-arithmetic.md`]: (text) => text.replace("rust,editable,should_panic", "rust,editable"),
      [`${lesson}/03-type-inference.md`]: (text) => text.replace("compile_fail=E0277", "compile_fail=E0382"),
      [`${lesson}/02-seconds-in-days/starter/main.rs`]: (text) => text.replaceAll("u16", "u32"),
      [`${lesson}/05-fibonacci/checks/larger_values.rs`]: (text) => text.replace("832040", "832041"),
      [`${lesson}/06-fibonacci-overflow.yaml`]: (text) => text.replace("answer: c", "answer: b"),
      "rust/rust-fundamentals/01-basics/02-types-and-values/06-values-quiz.yaml": (text) =>
        text.replace("answer: false", "answer: true"),
    })
    expect(code).toBe(1)
    expect(output).toContain("6 errors")
    for (const expected of [
      /01-arithmetic\.md: error: code block 2 should run, but does not: .*attempt to add with overflow/s,
      /03-type-inference\.md: error: code block 2 should fail with E0382, but fails with E0277, E0308/,
      /02-seconds-in-days\S*: error: the starter already passes every check/,
      /05-fibonacci\S*: error: check larger_values: the solution gets "failed".*checks\/larger_values\.rs:7:5/s,
      /06-fibonacci-overflow\.yaml: error: question inferred-from-call: the answer is "1705032704", but the program prints "6000000000"/,
      /06-values-quiz\.yaml: error: question char-or-string: the answer is yes, but the program does not compile: E0308/,
    ]) {
      expect(output).toMatch(expected)
    }
  })

  it("says so when the sandbox is not there", async () => {
    const good = sandbox
    sandbox = { ...sandbox, token: "wrong" }
    expect(await verify(repository)).toMatchObject({ code: 1, output: expect.stringContaining("SandboxDenied") })
    sandbox = good
  })
})
