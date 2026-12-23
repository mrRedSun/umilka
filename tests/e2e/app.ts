/**
 * The real app for one test file, and pages that remember everything that went over the wire and
 * everything the browser complained about.
 */
import { randomBytes } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright"
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest"
import { type Stack, startStack } from "../../tools/dev-stack.ts"

/** In this checkout, so two of them can be tested at once. */
export const catalogDir = join(import.meta.dirname, "../../data/e2e-catalog")

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer()
    probe.on("error", reject).listen(0, "127.0.0.1", () => {
      const address = probe.address()
      probe.close(() =>
        typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("no port")),
      )
    })
  })

export interface Exchange {
  readonly url: string
  readonly status: number
  readonly body: string
}

export interface Visit {
  readonly page: Page
  /** Every page and server-function answer so far, as sent. Programs and built files are not text. */
  readonly traffic: () => Promise<ReadonlyArray<Exchange>>
  /** What the browser complained about. A test that expects a complaint takes it out. */
  readonly complaints: Array<string>
}

export interface TestApp {
  readonly stack: () => Stack
  readonly logs: ReadonlyArray<string>
  /** A new browser profile: no storage, no cache. */
  readonly visit: (path: string, options?: BrowserContextOptions) => Promise<Visit>
}

/** Every test starts with a learner who has done nothing. */
export const useApp = (catalog = catalogDir): TestApp => {
  let stack: Stack | undefined
  let browser: Browser | undefined
  let visits: Array<Visit> = []
  let used = false
  const logs: Array<string> = []
  const dataDir = mkdtempSync(join(tmpdir(), "umilka-e2e-"))
  const running = () => {
    if (stack === undefined) throw new Error("the stack is not running")
    return stack
  }

  beforeAll(async () => {
    const port = await freePort()
    const project = `umilka-dev-test-${randomBytes(4).toString("hex")}`
    const [started, launched] = await Promise.all([
      startStack({
        ...{ host: "127.0.0.1", port, publicOrigin: `http://localhost:${port}`, dataDir, catalogDir: catalog, project },
        onLog: (line) => logs.push(line),
      }),
      chromium.launch(),
    ])
    stack = started
    browser = launched
  })
  afterAll(async () => {
    await browser?.close()
    await stack?.stop()
    rmSync(dataDir, { recursive: true, force: true })
  })
  beforeEach(async () => {
    if (used) await running().restartApp({ reset: true })
    used = true
  })
  afterEach(async () => {
    const complaints = visits.flatMap((visit) => visit.complaints)
    await Promise.all(visits.map(({ page }) => page.context().close()))
    visits = []
    expect(complaints).toEqual([])
  })

  return {
    stack: running,
    logs,
    visit: async (path, options = {}) => {
      if (browser === undefined) throw new Error("the browser is not running")
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })
      const page = await context.newPage()
      page.setDefaultTimeout(15_000)
      const complaints: Array<string> = []
      const exchanges: Array<Promise<Exchange>> = []
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          const at = event.target instanceof Element ? event.target.outerHTML.slice(0, 200) : ""
          reportError(new Error(`CSP ${event.effectiveDirective} ${event.blockedURI} ${at}`))
        })
      })
      page.on("console", (message) => {
        if (!["error", "warning"].includes(message.type())) return
        // Other test files start and stop stacks of their own at the same time, and every Docker
        // network that comes or goes makes Chromium drop requests in flight with this error. It is
        // the runner's doing, not the app's; a test that needs the request still fails on its own.
        if (message.text().includes("net::ERR_NETWORK_CHANGED")) return
        complaints.push(message.text())
      })
      page.on("pageerror", (error) => complaints.push(`uncaught: ${error.message}`))
      page.on("response", (response) => {
        const url = new URL(response.url())
        if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/api/artifacts/")) return
        const body = response.text().catch(() => "")
        exchanges.push(body.then((text) => ({ url: response.url(), status: response.status(), body: text })))
      })
      const visit = { page, complaints, traffic: () => Promise.all(exchanges) }
      visits.push(visit)
      await page.goto(`${running().origin}${path}`)
      return visit
    },
  }
}

export const lessons = {
  values: "/learn/rust-fundamentals/types-and-values",
  arithmetic: "/learn/rust-fundamentals/arithmetic-and-fibonacci",
} as const

export const step = (lesson: keyof typeof lessons, id: string) => `${lessons[lesson]}?step=${id}`

/** An exercise as a learner sees it. */
export const exercise = (page: Page) => {
  const code = page.getByRole("region", { name: "Your code" })
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  return {
    editor: code.getByRole("textbox"),
    output: code.getByRole("region", { name: "Output" }),
    /** The one sentence that says how it went. */
    status: code.getByRole("region", { name: "Output" }).getByRole("status"),
    run: button("Run"),
    check: button("Check"),
    stop: button("Stop"),
    next: button("Next step"),
    /** Does it again when the compile limiter asks to wait, as a learner would. */
    patiently: async (act: () => Promise<void>) => {
      const status = code.getByRole("region", { name: "Output" }).getByRole("status")
      for (;;) {
        await act()
        await expect.poll(() => status.innerText(), { timeout: 15_000 }).not.toMatch(/^(Compiling|Running|Press)/)
        const wait = /Try again in (\d+) s/.exec(await status.innerText())?.[1]
        if (wait === undefined) return
        await page.waitForTimeout(Number(wait) * 1000)
      }
    },
    /** Selects all and types over it, as a learner does. */
    write: async (text: string) => {
      await code.getByRole("textbox").click()
      await page.keyboard.press("ControlOrMeta+a")
      await page.keyboard.press("Delete")
      await page.keyboard.insertText(text)
    },
  }
}
