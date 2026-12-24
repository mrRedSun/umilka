/**
 * What goes over the wire: nothing a learner may not see yet, no request without the checks, and no
 * content in the logs. The secrets are read from the built course, so new content is covered.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { CourseBundle, type Doc, type Step } from "@workspace/domain"
import { Schema } from "effect"
import { beforeAll, describe, expect, it } from "vitest"
import { catalogDir, type Exchange, exercise, lessons, step, useApp } from "./app.ts"
import { fib } from "./programs.ts"
import { raw } from "./raw.ts"

const app = useApp()

interface Secret {
  readonly step: string
  readonly what: string
  readonly text: string
}
let steps: ReadonlyArray<Step> = []
let secrets: ReadonlyArray<Secret> = []
let open = ""

/** Quotes, line breaks and slashes look different in JSON and HTML, so compare the words between them. */
const phrases = (text: string): ReadonlyArray<string> =>
  text
    .split(/[^A-Za-z0-9 ,.()+=_-]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 10)

/** Text by text, because a sentence with `code` in it is sent in pieces. */
const texts = (value: unknown): ReadonlyArray<string> => {
  if (typeof value !== "object" || value === null) return []
  const own = "text" in value && typeof value.text === "string" ? [value.text] : []
  return [...own, ...Object.values(value).flatMap(texts)]
}
const words = (doc: Doc | null): ReadonlyArray<string> => texts(doc).flatMap(phrases)

const secretsOf = (step: Step): ReadonlyArray<Secret> => {
  const each = (what: string, texts: ReadonlyArray<string>) => texts.map((text) => ({ step: step.id, what, text }))
  switch (step._tag) {
    case "explainer":
      return []
    case "exercise": {
      const starter = Object.values(step.starter).join("\n")
      const solution = Object.values(step.solution).join("\n").split("\n")
      return [
        ...each("solution", solution.filter((line) => !starter.includes(line.trim())).flatMap(phrases)),
        ...each("notes", words(step.notes)),
        ...step.hints.flatMap((hint, i) => each(`hint ${i + 1}`, words(hint))),
        ...step.checks.items
          .filter(({ visibility }) => visibility === "hidden")
          .flatMap(({ title, source }) => each("hidden check", [title, ...phrases(source ?? "")])),
      ]
    }
    case "quiz":
      return step.questions.flatMap((question) => [
        ...each(`explanation ${question.id}`, words(question.explanation)),
        ...("options" in question
          ? question.options.flatMap(({ id, feedback }) => each(`feedback ${question.id} ${id}`, words(feedback)))
          : []),
      ])
  }
}

beforeAll(() => {
  const text = readFileSync(join(catalogDir, "rust-fundamentals.json"), "utf8")
  const { course } = Schema.decodeUnknownSync(Schema.fromJsonString(CourseBundle))(text)
  steps = course.modules.flatMap(({ lessons }) => lessons.flatMap((lesson) => lesson.steps))
  // What the page shows anyway is no secret, such as a phrase the instructions share with a hint.
  open = JSON.stringify(
    steps.map((step) => {
      if (step._tag === "explainer") return step
      if (step._tag === "exercise") {
        const visible = step.checks.items.filter(({ visibility }) => visibility === "visible")
        return [step.instructions, step.starter, step.title, visible]
      }
      return step.questions.map((question) => [
        question.prompt,
        "options" in question ? question.options.map(({ text }) => text) : [],
        // Folded lines too: the browser gets the whole program, and the learner can unfold it.
        "code" in question ? question.code.files : [],
      ])
    }),
  )
  secrets = steps.flatMap(secretsOf).filter(({ text }) => !open.includes(text))
})

const leaked = (traffic: ReadonlyArray<Exchange>) =>
  secrets.flatMap((secret) =>
    traffic
      .filter(({ body }) => body.includes(secret.text))
      .map(({ url }) => `${secret.step}: ${secret.what} "${secret.text}" in ${new URL(url).pathname}`),
  )

describe("secrets", () => {
  it("are known to this test for every sort", () => {
    const kinds = new Set(secrets.map(({ what }) => what.split(" ")[0]))
    expect([...kinds].sort()).toEqual(["explanation", "feedback", "hidden", "hint", "notes", "solution"])
    expect(secrets.some(({ text }) => text.includes("fib(25), 75025"))).toBe(true)
  })

  it("are not the program of a question, so an explanation or feedback may repeat it", () => {
    const questions = steps.flatMap((step) => (step._tag === "quiz" ? step.questions : []))
    const programs = questions.flatMap((question) => ("code" in question ? question.code.files : []))
    expect(programs.length).toBeGreaterThan(0)
    expect(programs.flatMap(({ source }) => phrases(source)).filter((text) => !open.includes(text))).toEqual([])
  })

  it("stay on the server through every page, a failing check and one that does not compile", async () => {
    const { page, traffic } = await app.visit("/")
    const { origin } = app.server()
    for (const path of ["/courses/rust-fundamentals", ...Object.values(lessons), "/credits"])
      await page.goto(`${origin}${path}`)
    // Also when the page asks for the lesson itself instead of being rendered with it. The button
    // waits until the page is live, and from then on links load data and not documents.
    await page.goto(`${origin}${step("values", "hello-world")}`)
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    await page.getByRole("link", { name: "Rust fundamentals" }).click()
    await page.getByRole("link", { name: /^Arithmetic/ }).click()
    await page.getByRole("link", { name: "Exercise: Fibonacci" }).last().click()

    const { write, check, output, status, patiently } = exercise(page)
    await write(fib("n"))
    await patiently(() => check.click())
    await expect.poll(() => status.innerText()).toBe("1 of 4 checks passed.")
    for (const [body, signature] of [
      ["n.to_string()", "fn fib(n: u32) -> String"],
      ["n + m", "fn fib(n: u32, m: u32) -> u32"],
    ] as const) {
      await write(fib(body, signature))
      await patiently(() => check.click())
      await expect.poll(() => status.innerText()).toMatch(/does not compile/)
      expect(await output.innerText()).not.toMatch(/75025|832040|larger_values/)
    }
    await write("fn main() {}\n")
    await patiently(() => check.click())
    await expect.poll(() => output.innerText()).toMatch(/cannot find function/)
    await write(fib('panic!("mine")'))
    await patiently(() => check.click())
    await expect.poll(() => status.innerText()).toBe("0 of 4 checks passed.")

    const all = await traffic()
    expect(all.some(({ url, body }) => url.includes("/_serverFn/") && body.includes("Exercise: Fibonacci"))).toBe(true)
    expect(leaked(all)).toEqual([])
    // Numbers in the hidden check, wherever the compiler or the plan might have put them.
    expect(all.filter(({ body }) => /75025|832040|larger_values\.rs/.test(body)).map(({ url }) => url)).toEqual([])
    expect(all.filter(({ body }) => /["']?\banswer["']?:/.test(body)).map(({ url }) => url)).toEqual([])
  }, 90_000)

  it("come out one by one, each when it was earned", async () => {
    const { page, traffic } = await app.visit(step("arithmetic", "fibonacci"))
    const kinds = async () => [...new Set(leaked(await traffic()).map((line) => line.replace(/ ".*/, "")))]
    await page.getByRole("button", { name: "Show a hint (1 of 2)" }).click()
    await page.getByText("Hint 1").waitFor()
    expect(await kinds()).toEqual(["fibonacci: hint 1"])

    await page.goto(`${app.server().origin}${step("arithmetic", "fibonacci-overflow")}`)
    await page.getByRole("radio", { name: /wrapping_add/ }).check()
    await page.getByRole("button", { name: "Check answer" }).click()
    await page.getByText("Not right", { exact: true }).waitFor()
    expect((await kinds()).sort()).toEqual(["fibonacci-overflow: feedback fix-the-overflow b", "fibonacci: hint 1"])
  })
})

describe("requests", () => {
  const post = { method: "POST", body: '{"data":{}}' }
  const json = { "content-type": "application/json" }

  it("that change something need our own page", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    const found = page.waitForRequest((sent) => sent.url().includes("/_serverFn/"))
    await page.getByRole("button", { name: "Continue" }).click()
    const real = await found
    const path = new URL(real.url()).pathname
    const body = real.postData() ?? ""

    const own = { ...json, "x-umilka-request": "1", "sec-fetch-site": "same-origin" }
    const foreign = [json, { ...own, "x-umilka-request": "" }, { ...own, "sec-fetch-site": "cross-site" }]
    for (const headers of foreign) expect((await raw(app, path, { ...post, headers })).status).toBe(403)
    // With them it works, and a body that makes no sense is refused without a word about why.
    expect((await raw(app, path, { method: "POST", headers: own, body })).status).toBe(200)
    for (const bad of [body.replace("rust-fundamentals", "../etc"), '{"data":{}}', "{", ""]) {
      const refused = await raw(app, path, { method: "POST", headers: own, body: bad })
      expect([refused.status, refused.body]).toEqual([400, "Bad request"])
    }
    expect((await raw(app, "/", { headers: { host: "evil.example" } })).status).toBe(421)
  })

  it("for a program are answered to its learner only when it exists", async () => {
    for (const id of ["0".repeat(64), "nonsense", "..%2f..%2fapp.sqlite"]) {
      expect((await raw(app, `/api/artifacts/${id}`)).status).toBe(404)
    }
  })

  it("without a session reach the course page, the credits and the licences", async () => {
    for (const path of ["/courses/rust-fundamentals", "/credits"]) expect((await raw(app, path)).status).toBe(200)
    for (const name of ["Apache-2.0", "CC-BY-4.0", "OFL-1.1-Mona-Sans", "OFL-1.1-Handjet", "shadcn-ui"]) {
      const { status, body, headers } = await raw(app, `/licenses/${name}.txt`)
      expect([status, headers["content-type"]]).toEqual([200, "text/plain; charset=utf-8"])
      expect(body).toBe(readFileSync(join(import.meta.dirname, "../../LICENSES", `${name}.txt`), "utf8"))
    }
    const packages = await raw(app, "/licenses/browser-packages.txt")
    expect(packages.body).toContain("react-dom")
    expect((await raw(app, "/licenses/README.md")).status).toBe(404)
    const missing = await raw(app, "/nope")
    expect(missing.status).toBe(404)
    expect(missing.body).toContain("There is nothing here")
    expect((await raw(app, "/healthz")).status).toBe(200)
  })

  it("are logged by route, without anything a learner wrote", async () => {
    const { page } = await app.visit(`${step("values", "two-lines")}&private=in-the-url`)
    const { write, run, output } = exercise(page)
    await write('fn main() { println!("very-private"); }')
    await run.click()
    await output.getByText("very-private").waitFor()
    await expect.poll(() => app.logs.join("\n")).toContain('"CompileRun"')
    const text = app.logs.join("\n")
    expect(text).toContain('"/learn/$courseId/$lessonId"')
    expect(text).not.toMatch(/very-private|in-the-url|two-lines|rust-fundamentals/)
  })
})

describe("stopping", () => {
  it("SIGTERM during a compile gives it a few seconds, then ends it and exits cleanly", async () => {
    const { page, complaints } = await app.visit(step("values", "two-lines"))
    const { write, run, status } = exercise(page)
    // Evaluated by the compiler and endless: it compiles until its limit of 10 s of CPU time.
    await write(readFileSync(new URL("../sandbox/probes/const_eval_spin.rs", import.meta.url), "utf8"))
    await page.getByText("Saved", { exact: true }).waitFor()
    await run.click()
    await expect.poll(() => status.innerText()).toBe("Compiling.")
    await page.waitForTimeout(500)

    const started = performance.now()
    expect(await app.server().stop()).toBe(0)
    const took = performance.now() - started
    // Longer than nothing, so the compile was under way. Shorter than Docker's patience of 10 s.
    expect(took).toBeGreaterThan(4_000)
    expect(took).toBeLessThan(8_500)
    expect(app.logs.at(-1)).toContain('"stopped"')
    await expect.poll(() => status.innerText()).toMatch(/server|Try again/)
    // The browser mentions the answer that failed.
    expect(complaints.splice(0).length).toBeLessThanOrEqual(1)
  })
})
