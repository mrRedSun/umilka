/**
 * The browser executor in a real browser, under the CSP the app will send, on a real Rust program
 * (packages/runner/test/fixtures/probes.rs).
 */

import { rust } from "@workspace/tech-rust"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { openPage, type TestPage } from "../support/browser.ts"
import { engine } from "../support/engine.ts"
import type { ExecOptions, PageApi } from "./page.ts"

declare const api: PageApi

let test: TestPage
beforeAll(async () => {
  test = await openPage()
})
afterAll(() => test?.close())
// A new executor has no stopped workers of an earlier test to wait for.
beforeEach(() => test.page.evaluate(() => api.fresh()))

const exec = (mode: string, options: ExecOptions = {}, ...args: ReadonlyArray<string>) =>
  test.page.evaluate(([argv, options]) => api.exec(argv, options), [[mode, ...args], options] as const)
const workers = () => test.page.evaluate(() => api.workers())
const explain = (outcome: Awaited<ReturnType<typeof exec>>["outcome"]) =>
  outcome === null ? null : rust.harness.explain(outcome).message

describe("the browser executor", () => {
  it("finds here what it needs, and says so when a part of it is missing", async () => {
    expect(await test.page.evaluate(() => api.canExecute())).toBe(true)
    const lacking = await test.page.evaluate(() => {
      const { WebAssembly, Worker } = globalThis
      try {
        // As a browser from before module workers: it never asks how the script is to be loaded.
        globalThis.Worker = class extends Worker {
          constructor(url: string | URL) {
            super(url)
          }
        }
        const modules = api.canExecute()
        globalThis.Worker = Worker
        Reflect.deleteProperty(globalThis, "WebAssembly")
        return [modules, api.canExecute()]
      } finally {
        Object.assign(globalThis, { WebAssembly, Worker })
      }
    })
    expect(lacking).toEqual([false, false])
  })

  it("runs programs one after the other in one worker, each fresh", async () => {
    expect((await exec("hello")).outcome).toMatchObject({ _tag: "Exited", code: 0, stdout: "hello 🌍\n" })
    for (let i = 0; i < 2; i++) expect((await exec("static")).outcome).toMatchObject({ stdout: "1\n" })
    expect((await exec("env")).outcome).toMatchObject({ stdout: "0\n" })
    expect(await workers()).toBe(1)
  })

  it("a panic ends its own program only", async () => {
    const { outcome } = await exec("panic")
    expect(outcome).toMatchObject({ _tag: "Trapped", stderr: expect.stringContaining("on purpose") })
    expect(explain(outcome)).toBeNull()
    expect((await exec("hello")).outcome).toMatchObject({ _tag: "Exited" })
    expect(await workers()).toBe(1)
  })

  it("explains both sorts of stack overflow, with statics intact", async () => {
    const small = await exec("recurse-small")
    expect(small.outcome).toMatchObject({ _tag: "Trapped" })
    expect(explain(small.outcome)).toMatch(/^Stack overflow/)
    const big = await exec("recurse-big")
    expect(explain(big.outcome)).toMatch(/^Stack overflow/)
    expect(new Set(big.outcome?.stderr.trimEnd().split("\n"))).toEqual(new Set(["intact!!"]))
    expect((await exec("hello")).outcome).toMatchObject({ _tag: "Exited" })
  })

  it("keeps the 64 MiB memory cap and explains it", async () => {
    for (const mode of ["allocate", "grow"]) {
      expect(explain((await exec(mode)).outcome)).toBe("Out of memory: programs here can use 64 MiB.")
    }
  })

  it("shows two lines printed before a silent endless loop, at once and after the timeout", async () => {
    const { outcome, events, ms } = await exec("two-lines-then-spin", { wallMs: 600 })
    expect(outcome).toEqual({ _tag: "TimedOut", stdout: "one\ntwo\n", stderr: "", limitMs: 600 })
    expect(ms).toBeLessThan(1_500)
    const shown = events.filter((event) => event._tag === "Output")
    expect(shown.map((event) => event.text).join("")).toBe("one\ntwo\n")
    // Seen while the program was still running, not at its end.
    expect(shown.at(-1)?.at).toBeLessThan(500)
    expect(explain(outcome)).toBe("Stopped after 0.6 s. The last lines it printed may be missing.")
  })

  it("shows lines printed after a pause that followed 200 other lines", async () => {
    const { outcome } = await exec("burst-pause-then-spin", { wallMs: 900 })
    expect(outcome?.stdout.endsWith("line 199\nafter\nthe pause\n")).toBe(true)
  })

  it.each(["flood", "flood-bytes"])("stops a %s at 64 KiB without blocking the page", async (mode) => {
    const { outcome, events, ms, pageBlockedMs } = await exec(mode)
    expect(outcome).toMatchObject({ _tag: "OutputLimit", limitBytes: 65_536 })
    expect((outcome?.stdout ?? "").length + (outcome?.stderr ?? "").length).toBe(65_536)
    expect(explain(outcome)).toBe("Stopped: it printed more than 64 KiB.")
    expect(ms).toBeLessThan(3_000)
    expect(events.length).toBeLessThan(100)
    expect(pageBlockedMs).toBeLessThan(80)
  })

  it("stops a program in the middle of a run, and runs the next one", async () => {
    const stopped = await exec("two-lines-then-spin", { stopAfterMs: 300 })
    expect(stopped.outcome).toBeNull()
    expect(stopped.ms).toBeLessThan(1_000)
    expect((await exec("hello")).outcome).toMatchObject({ _tag: "Exited" })
    expect(await workers()).toBe(2)
  })

  it("lets two stopped programs wind down and makes the third wait, on four timeouts in a row", async () => {
    const runs = []
    const started = performance.now()
    const ended: Array<number> = []
    for (let i = 0; i < 4; i++) {
      runs.push(await exec("spin", { wallMs: 200 }))
      ended.push(performance.now() - started)
    }
    expect(runs.map((run) => run.outcome?._tag)).toEqual(Array(4).fill("TimedOut"))
    const waits = runs.map((run) => run.events.flatMap((event) => (event._tag === "CoolingDown" ? [event.ms] : [])))
    expect(waits.map((wait) => wait.length)).toEqual([0, 0, 1, expect.any(Number)])
    // The first takes 200 ms, the third starts 2,100 ms after that and takes 200 ms too. How much of it
    // the third has to wait depends on how long this machine took for the second.
    expect(waits[2]?.[0]).toBeLessThan(2_100)
    expect(ended[2]).toBeGreaterThan(2_400)
    // The wait is not taken from the program's own time.
    expect(runs[2]?.outcome).toMatchObject({ limitMs: 200 })
  })

  it("broke no rule of the CSP so far, and the CSP is there", async () => {
    expect(test.violations).toEqual([])
    // The page cannot compile wasm, and a worker cannot reach the network.
    expect(await test.page.evaluate(() => api.compileInPage())).toMatch(/Content Security Policy|CSP/)
    expect(await test.page.evaluate(() => api.fetchInWorker())).toContain("TypeError")
    // Both were reported, so the empty list above means something. WebKit refuses both and reports neither:
    // that it reports at all is shown with a style attribute.
    if (engine === "webkit") await test.page.evaluate(() => document.body.setAttribute("style", "color: red"))
    for (const reported of engine === "webkit" ? [/style-src-attr/] : [/wasm-eval/, /connect-src/]) {
      await expect.poll(() => test.violations.join("\n")).toMatch(reported)
    }
  })
})
