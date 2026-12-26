/** `commands/feedback.mjs` as a program, on a database with feedback in it. */
import { execFile } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Feedback, type FeedbackInput } from "@workspace/app/feedback"
import { CheckId, CourseId, contentDigest, FilePath, OptionId, QuestionId, StepId } from "@workspace/domain"
import type { StepScreen } from "@workspace/domain/feedback"
import { Effect } from "effect"
import { build } from "esbuild"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { databaseFile } from "../src/index.ts"
import { courseSource, learner, makeApp } from "./support.ts"

const root = mkdtempSync(join(tmpdir(), "umilka-feedback-command-"))
const catalog = join(root, "catalog")
const script = join(root, "feedback.mjs")
afterAll(() => rmSync(root, { recursive: true, force: true }))

const run = (dataDir: string, ...words: ReadonlyArray<string>) =>
  new Promise<{ status: unknown; stdout: string; stderr: string }>((resolve) => {
    const env = { PATH: process.env.PATH, DATA_DIR: dataDir, CATALOG_DIR: catalog }
    execFile(process.execPath, [script, ...words], { env }, (error, stdout, stderr) =>
      resolve({ status: error === null ? 0 : error.code, stdout, stderr }),
    )
  })
/** What it printed, of a run that has to end well. */
const said = async (dataDir: string, ...words: ReadonlyArray<string>) => {
  const { status, stdout, stderr } = await run(dataDir, ...words)
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" })
  return stdout
}

const main = FilePath.make("main.rs")
const util = FilePath.make("util.rs")
const whole = (text: string) => ({ text, leftOut: 0 })
const code: StepScreen = {
  _tag: "exercise",
  files: [
    { path: main, ...whole("fn main() {\n    half(4);\n}\n") },
    { path: util, text: "given", leftOut: 12 },
  ],
  open: util,
  last: {
    ofThisCode: false,
    result: {
      _tag: "Checked",
      messages: [whole("warning: unused variable\n --> main.rs:2:9")],
      messagesLeftOut: 0,
      checks: [
        { id: CheckId.make("shown"), grade: "failed", detail: whole("expected 2\nfound 3") },
        { id: CheckId.make("secret"), grade: "passed", detail: null },
      ],
    },
  },
}
const answered: StepScreen = {
  ...{ _tag: "quiz", question: QuestionId.make("one"), number: 1 },
  ...{ chosen: [OptionId.make("a")], verdict: "wrong" },
}
/** What somebody could send to change what whoever reads it sees. */
const hostile = "Fine.\u001b[2J\u001b]0;title\u0007\r\u009b1A \u202etxt\n\nFeedback 99, open\n  Course   Another"

/** A server's data, with four texts on it. */
const seeded = async (name: string): Promise<string> => {
  const dataDir = join(root, name)
  mkdirSync(dataDir)
  const send = (stepId: string, text: string, screen: StepScreen | null = null) => {
    const input: FeedbackInput = {
      ...{ courseId: CourseId.make("course"), stepId: StepId.make(stepId), text, screen },
      browser: { userAgent: "A browser", width: 390, height: 844, theme: "light", vimMode: false },
    }
    return Effect.flatMap(learner("learn"), (a) => Feedback.use((feedback) => feedback.send(a, input)))
  }
  await Effect.runPromise(
    Effect.gen(function* () {
      yield* send("quiz", "B is right too.", answered)
      yield* send("half", "The second line\nneeds a space.", code)
      yield* send("intro", hostile)
      yield* send("half", "Halve what?", code)
    }).pipe(Effect.provide(makeApp({ filename: databaseFile(dataDir) }))),
  )
  return dataDir
}

let read: string
beforeAll(async () => {
  // In one file, as in the image: it starts four times as fast as from its sources.
  await build({
    ...{ entryPoints: [join(import.meta.dirname, "../../../apps/web/scripts/feedback.ts")], outfile: script },
    ...{ bundle: true, platform: "node", target: "node24", format: "esm", logLevel: "error" },
    banner: { js: 'import{createRequire}from"node:module";const require=createRequire(import.meta.url);' },
  })
  mkdirSync(join(catalog, "assets"), { recursive: true })
  const bundle = { format: 1, digest: contentDigest("course"), course: courseSource }
  writeFileSync(join(catalog, "course.json"), JSON.stringify(bundle))
  read = await seeded("read")
})

const minute = /\d{4}-\d\d-\d\d \d\d:\d\d UTC/g

describe("feedback list", () => {
  it("has the course's order, titles, texts and numbers", async () => {
    expect((await said(read, "list")).replaceAll(minute, "<time>")).toBe(`A course

  First > Intro
    3  explainer, <time>, from dev-learner
      | Fine.\\u001b[2J\\u001b]0;title\\u0007\\u000d\\u009b1A \\u202etxt
      |
      | Feedback 99, open
      |   Course   Another

  First > Half
    2  exercise, <time>, from dev-learner
      | The second line
      | needs a space.
    4  exercise, <time>, from dev-learner
      | Halve what?

  Second > Quiz
    1  quiz, <time>, from dev-learner
      | B is right too.

4 in all. More about one: show <id>
`)
  })

  it("has everything that is stored as JSON, with no control character in it", async () => {
    const text = await said(read, "list", "--json")
    expect(text).not.toMatch(/(?!\n)[\p{Cc}\u202a-\u202e]/u)
    const entries = JSON.parse(text)
    expect(entries.map(({ id }: { id: number }) => id)).toEqual([3, 2, 4, 1])
    expect(entries[0].text).toBe(hostile)
    expect(entries[1]).toEqual({
      ...{ id: 2, from: { username: "dev-learner", displayName: expect.any(String) } },
      ...{ courseId: "course", lessonId: "first", stepId: "half", text: "The second line\nneeds a space." },
      context: {
        umilka: "1.2.3",
        course: { title: "A course", version: "0.1.0", digest: contentDigest("course") },
        lesson: { title: "First" },
        step: { title: "Half", kind: "exercise" },
        ...{ screen: code, asked: null },
        browser: { userAgent: "A browser", width: 390, height: 844, theme: "light", vimMode: false },
      },
      ...{ inCourse: true, courseTitle: "A course", lessonTitle: "First", stepTitle: "Half" },
      ...{ sentAt: expect.stringMatching(/^\d{4}-.*Z$/), done: null },
    })
    expect(entries[3].context).toMatchObject({
      screen: answered,
      asked: {
        prompt: "Which?",
        options: [
          { id: "a", text: "A" },
          { id: "b", text: "B" },
        ],
      },
    })
  })

  it("can be of one course, and says when there is nothing", async () => {
    const [one, none, noJson] = await Promise.all([
      said(read, "list", "--course", "course", "--json"),
      said(read, "list", "--course", "another"),
      said(read, "list", "--course", "another", "--json"),
    ])
    expect(JSON.parse(one)).toHaveLength(4)
    expect(none).toBe("No open feedback on another.\n")
    expect(noJson).toBe("[]\n")
  })
})

describe("feedback show", () => {
  it("has the files as files, what the checks said and what was open", async () => {
    expect((await said(read, "show", "2")).replaceAll(minute, "<time>")).toBe(`Feedback 2, open
  Course   A course (course), version 0.1.0, ${contentDigest("course")}
  Lesson   First (first)
  Step     Half (half), exercise
  From     dev-learner (Development learner), <time>
  umilka   1.2.3
  Window   390 x 844, light, Vim mode off
  Browser  A browser

They wrote
  | The second line
  | needs a space.

main.rs
     1 | fn main() {
     2 |     half(4);
     3 | }

util.rs, which is open
     1 | given
  (cut here: 12 more characters)

The code: last result, of an earlier version of the code
  failed   shown
    | expected 2
    | found 3
  passed   secret
  The compiler said:
    | warning: unused variable
    |  --> main.rs:2:9
`)
  })

  it("has the question of a quiz with what was chosen", async () => {
    expect(await said(read, "show", "1")).toContain(`
Question 1 (one), answer wrong
  | Which?
  [x] a: A
  [ ] b: B
`)
  })
})

describe("feedback done and reopen", () => {
  it("take out of the list and put back", async () => {
    const dataDir = await seeded("change")
    const open = async () => JSON.parse(await said(dataDir, "list", "--json")).map(({ id }: { id: number }) => id)
    expect(await said(dataDir, "done", "2", "#4", "--note", "fixed", "in", "#170")).toBe("Done: 2, 4\n")
    const [left, list, all] = await Promise.all([open(), said(dataDir, "list"), said(dataDir, "list", "--all")])
    expect(left).toEqual([3, 1])
    expect(list).not.toContain("Halve what?")
    expect(all).toContain("Halve what?")
    expect(all.replaceAll(minute, "<time>")).toContain("from dev-learner, done <time>: fixed in #170")

    expect(await said(dataDir, "reopen", "4")).toBe("Open again: 4\n")
    const wrong = await run(dataDir, "done", "1", "77")
    expect(wrong).toEqual({
      ...{ status: 1, stdout: "", stderr: "There is no feedback with the number 77. Nothing was changed.\n" },
    })
    expect(await open()).toEqual([3, 4, 1])
  })
})

describe("feedback with other words", () => {
  it("says what it can do, and refuses what it does not know", async () => {
    const [usage, wrong] = await Promise.all([said(read), run(read, "remove", "1")])
    expect(usage).toContain("Usage: feedback")
    expect({ ...wrong, stderr: wrong.stderr.split("\n")[0] }).toEqual({
      ...{ status: 1, stdout: "", stderr: "There is no command remove." },
    })
  })

  it("makes no database where there is none", async () => {
    const { status, stderr } = await run(join(root, "nowhere"), "list")
    expect(status).toBe(1)
    expect(stderr).toContain("no database at")
  })
})
