/**
 * What the editor's motion costs: `node tests/support/editor-timings.ts [checkout] [run...]`. Real keys
 * on a file of 2,000 lines with the CPU slowed four times. Give it a checkout without the motion to
 * compare with, and parts of the runs' names to do only those.
 */
import { join, resolve } from "node:path"
import type { Page } from "playwright"
import type { EditorApi } from "../../apps/web/test/editor-page.ts"
import { openPage } from "./browser.ts"
import { press } from "./vim-keys.ts"

declare const api: EditorApi

const [checkout = join(import.meta.dirname, "../.."), ...wanted] = process.argv.slice(2)
const root = resolve(checkout)
const text = Array.from({ length: 500 }, (_, i) =>
  [`fn step_${i}(value: u32) -> u32 {`, `    let next = value * ${i};`, `    println!("{next} of {value}");`, "}"].join(
    "\n",
  ),
).join("\n")

interface Sample {
  readonly paints: Array<number>
  readonly frames: Array<number>
  readonly longTasks: Array<number>
  stop: () => void
}
declare global {
  var sample: Sample
}

/** From the key to the frame after it, the time between frames, and tasks above 50 ms. */
const watch = (page: Page) =>
  page.evaluate(() => {
    const paints: Array<number> = []
    const frames: Array<number> = []
    const longTasks: Array<number> = []
    let running = true
    const onKey = (event: KeyboardEvent) => {
      requestAnimationFrame(() => {
        // A message posted in the last callback of a frame arrives after the frame is painted.
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => paints.push(performance.now() - event.timeStamp)
        port2.postMessage(null)
      })
    }
    let last = performance.now()
    const frame = (now: number) => {
      frames.push(now - last)
      last = now
      if (running) requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    const observer = new PerformanceObserver((list) => {
      for (const { duration } of list.getEntries()) longTasks.push(duration)
    })
    observer.observe({ type: "longtask" })
    addEventListener("keydown", onKey, { capture: true })
    globalThis.sample = {
      ...{ paints, frames, longTasks },
      stop: () => {
        running = false
        observer.disconnect()
        removeEventListener("keydown", onKey, { capture: true })
      },
    }
  })

const at = (values: ReadonlyArray<number>, share: number): string => {
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[Math.min(Math.floor(sorted.length * share), sorted.length - 1)] ?? 0).toFixed(1)
}

const { page, close } = await openPage(undefined, join(root, "apps/web/test/editor-page.ts"))
await page.setViewportSize({ width: 1280, height: 720 })
const cdp = await page.context().newCDPSession(page)

/** Keys at a steady rate, whatever the page does in the meantime. */
const steadily = async (count: number, everyMs: number, act: (i: number) => Promise<void>) => {
  const started = performance.now()
  const acts: Array<Promise<void>> = []
  for (let i = 0; i < count; i++) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(started + i * everyMs - performance.now(), 0)))
    acts.push(act(i))
  }
  await Promise.all(acts)
}

const typed = "let total = first + second; "
const runs: Readonly<Record<string, { prepare?: string; keys: () => Promise<void>; sum: string }>> = {
  "hold j": {
    keys: async () => {
      await steadily(90, 33, () => page.keyboard.down("j"))
      await page.keyboard.up("j")
    },
    sum: "line",
  },
  "hold Ctrl-D": {
    keys: async () => {
      await page.keyboard.down("Control")
      await steadily(60, 33, () => page.keyboard.down("d"))
      await page.keyboard.up("d")
      await page.keyboard.up("Control")
    },
    sum: "line",
  },
  "type at 15 keys a second": {
    prepare: "200GO",
    keys: () => steadily(60, 1000 / 15, (i) => page.keyboard.type(typed[i % typed.length] ?? " ")),
    sum: "line",
  },
  "macro of 200 steps": {
    prepare: "qajA;<Esc>q",
    keys: async () => {
      await press(page, "200@a")
      await page.waitForTimeout(3000)
    },
    sum: "line",
  },
}

const rows: Array<Record<string, string>> = []
for (const [name, { prepare = "", keys }] of Object.entries(runs)) {
  if (wanted.length > 0 && !wanted.some((part) => name.includes(part))) continue
  await page.evaluate((text) => {
    api.close()
    api.open("main.rs", { text, height: 680 })
  }, text)
  await press(page, prepare)
  await page.waitForTimeout(500)
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 })
  await watch(page)
  await keys()
  await page.waitForTimeout(400)
  const { paints, frames, longTasks } = await page.evaluate(() => {
    const { paints, frames, longTasks, stop } = globalThis.sample
    stop()
    return { paints, frames, longTasks }
  })
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 })
  const { text: now, cursor } = await page.evaluate(() => api.looks("main.rs"))
  rows.push({
    run: name,
    "key to paint, median": at(paints, 0.5),
    "95%": at(paints, 0.95),
    "frame, median": at(frames, 0.5),
    "frame, 95%": at(frames, 0.95),
    "frame, longest": at(frames, 1),
    "tasks > 50 ms": String(longTasks.length),
    "longest task": at(longTasks, 1),
    "ends on line": String(now.slice(0, cursor).split("\n").length),
    length: String(now.length),
  })
}
await close()
const columns = Object.keys(rows[0] ?? {})
const table = [columns, columns.map(() => "---"), ...rows.map((row) => columns.map((column) => row[column] ?? ""))]
process.stdout.write(`${table.map((cells) => `| ${cells.join(" | ")} |`).join("\n")}\n`)
