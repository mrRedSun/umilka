/**
 * The real app for one test file, and pages that remember everything that went over the wire and
 * everything the browser complained about.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Browser, BrowserContextOptions, Page } from "playwright"
import { afterAll, afterEach, beforeAll, beforeEach, expect, inject } from "vitest"
import { type App, startApp } from "../../tools/dev-stack.ts"
import { engine, isAdvice, launch } from "../support/engine.ts"
import { httpsInFront } from "./https.ts"
import { startLate } from "./late-start.ts"

/** In this checkout, so two of them can be tested at once. The whole course, as built. */
export const fullCatalogDir = join(import.meta.dirname, "../../data/e2e-catalog-full")
/**
 * The course with only its two sample lessons, which the tests of the app are written against. A new
 * lesson changes no count, title or order these tests see; the walk through every step uses the whole one.
 */
export const catalogDir = join(import.meta.dirname, "../../data/e2e-catalog")
/** The lessons that `catalogDir` keeps, in course order. */
export const sampleLessons = ["types-and-values", "arithmetic-and-fibonacci"] as const

export const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer()
    probe.on("error", reject).listen(0, "127.0.0.1", () => {
      const address = probe.address()
      probe.close(() =>
        typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("no port")),
      )
    })
  })

/**
 * What the browser says about a page change that lost only its fade. The next page came before the last one
 * had faded in, or the browser's own drawing got no processor for 4 s: the update itself waits for nothing
 * (slow-page-change.test.ts).
 */
const lostFades = [
  "Transition was skipped. New ViewTransition started",
  "Transition was aborted because of timeout in DOM update. DOM update timed out",
]

/** What a line is compared with, as `expect.stringContaining` makes it. */
interface Line {
  readonly asymmetricMatch: (said: unknown) => boolean
}

/**
 * What the console says of requests that failed, which each test that makes one fail expects. Chromium
 * reports one answered with an error and one that never arrived, WebKit only the first, Firefox neither.
 */
export const failures = {
  answered: (status: number, times = 1): Array<Line> =>
    engine === "firefox" ? [] : Array(times).fill(expect.stringContaining(String(status))),
  lost: (times = 1): Array<Line> =>
    engine === "chromium" ? Array(times).fill(expect.stringContaining("ERR_FAILED")) : [],
}

/**
 * Waits for the lines that a test expects, and takes them out. A line can come after the words on the page that
 * say the same. Their order does not matter, but a line that is not expected fails the test here, and one that
 * comes later fails it at its end.
 */
export const takeComplaints = async (complaints: Array<string>, expected: ReadonlyArray<Line>): Promise<void> => {
  await expect.poll(() => complaints.length).toBeGreaterThanOrEqual(expected.length)
  const unexpected = complaints.splice(0)
  const missing = expected.filter((line) => {
    const at = unexpected.findIndex((said) => line.asymmetricMatch(said))
    if (at >= 0) unexpected.splice(at, 1)
    return at < 0
  })
  expect({ unexpected, missing }).toEqual({ unexpected: [], missing: [] })
}

/** Firefox says of each module still on its way when its page is left that it failed to load. */
export const forgetCutShort = (complaints: Array<string>) => {
  if (engine !== "firefox") return
  const others = complaints.filter((complaint) => !complaint.includes("Loading failed for the module"))
  complaints.splice(0, complaints.length, ...others)
}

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

export interface VisitOptions extends BrowserContextOptions {
  /** What `navigator.platform` says. The headers follow `userAgent`. */
  readonly platform?: string
  /** For a test that means to act before the page is alive: what to wait for instead. */
  readonly waitUntil?: Waited
  /** Done to the new page before it goes anywhere. */
  readonly arrange?: (page: Page) => Promise<void>
}

type Waited = NonNullable<Parameters<Page["goto"]>[1]>["waitUntil"]

export interface TestApp {
  readonly server: () => App
  /** Where the app itself listens, over plain http: not where the browser goes, in WebKit. */
  readonly port: () => number
  readonly logs: ReadonlyArray<string>
  readonly dataDir: string
  /**
   * A new browser profile: no storage, no cache. The page is alive (`live`) when this resolves, and so is every new
   * document that a `goto`, `reload`, `goBack` or `goForward` of a page in it loads.
   */
  readonly visit: (path: string, options?: VisitOptions) => Promise<Visit>
}

/**
 * Every test starts with a learner who has done nothing, or, with accounts, a server nobody has set
 * up yet.
 */
export const useApp = ({
  catalog = catalogDir,
  authMode = "dev-learner",
  settings = {},
  compiler = "compiler",
  scrollbars = false,
}: {
  readonly catalog?: string
  readonly authMode?: "dev-learner" | "accounts"
  /** More variables for the app. */
  readonly settings?: Readonly<Record<string, string>>
  /** Which sandbox of setup.ts. */
  readonly compiler?: "compiler" | "smallCompiler"
  /** Scrollbars that take up room, as with a mouse. Playwright hides them. */
  readonly scrollbars?: boolean
} = {}): TestApp => {
  let server: App | undefined
  let listening = 0
  let front: Awaited<ReturnType<typeof httpsInFront>> | undefined
  let browser: Browser | undefined
  let visits: Array<Visit> = []
  let used = false
  const logs: Array<string> = []
  const dataDir = mkdtempSync(join(tmpdir(), "umilka-e2e-"))
  const running = () => {
    if (server === undefined) throw new Error("the app is not running")
    return server
  }

  beforeAll(async () => {
    const port = await freePort()
    listening = port
    // WebKit takes no `Secure` cookie over http, so it gets the app over https (https.ts).
    front = engine === "webkit" ? await httpsInFront(port) : undefined
    const [started, launched] = await Promise.all([
      startApp({
        ...{
          host: "127.0.0.1",
          port,
          publicOrigin: front?.origin ?? `http://localhost:${port}`,
          dataDir,
          catalogDir: catalog,
          authMode,
          settings,
        },
        compiler: inject(compiler),
        onLog: (line) => logs.push(line),
      }),
      // Only Chromium has to be told not to hide them.
      launch(scrollbars && engine === "chromium" ? { ignoreDefaultArgs: ["--hide-scrollbars"] } : {}),
    ])
    server = started
    browser = launched
  })
  afterAll(async () => {
    await browser?.close()
    await server?.stop()
    await front?.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  beforeEach(async () => {
    if (used) await running().restart({ reset: true })
    used = true
  })
  afterEach(async () => {
    const complaints = visits.flatMap((visit) => visit.complaints)
    await Promise.all(visits.map(({ page }) => page.context().close()))
    visits = []
    expect(complaints).toEqual([])
  })

  return {
    server: running,
    port: () => listening,
    logs,
    dataDir,
    visit: async (path, { platform, waitUntil, arrange, ...options } = {}) => {
      if (browser === undefined) throw new Error("the browser is not running")
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        // Nobody signed the certificate of https.ts.
        ignoreHTTPSErrors: front !== undefined,
        // Playwright's WebKit says that it is Safari on a Mac, while `navigator.platform`, which the editor
        // goes by, is this machine's. The app would name Mac keys that the editor does not take.
        ...(engine === "webkit" && {
          userAgent: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${browser.version()} Safari/605.1.15`,
        }),
        ...options,
      })
      await startLate(context)
      // Without scripts no page comes alive.
      if (options.javaScriptEnabled !== false) context.on("page", waitForLife)
      const page = await context.newPage()
      page.setDefaultTimeout(15_000)
      const complaints: Array<string> = []
      const exchanges: Array<Promise<Exchange>> = []
      if (platform !== undefined) {
        await page.addInitScript((platform) => {
          Object.defineProperty(Navigator.prototype, "platform", { get: () => platform })
        }, platform)
      }
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          const at = event.target instanceof Element ? event.target.outerHTML.slice(0, 200) : ""
          reportError(new Error(`CSP ${event.effectiveDirective} ${event.blockedURI} ${at}`))
        })
      })
      page.on("console", (message) => {
        if (["error", "warning"].includes(message.type()) && !isAdvice(message.text())) complaints.push(message.text())
      })
      page.on("pageerror", ({ message }) => {
        if (!lostFades.includes(message)) complaints.push(`uncaught: ${message}`)
      })
      page.on("response", (response) => {
        const url = new URL(response.url())
        if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/api/artifacts/")) return
        const body = response.text().catch(() => "")
        exchanges.push(body.then((text) => ({ url: response.url(), status: response.status(), body: text })))
      })
      const visit = { page, complaints, traffic: () => Promise.all(exchanges) }
      visits.push(visit)
      await arrange?.(page)
      await page.goto(`${running().origin}${path}`, waitUntil === undefined ? {} : { waitUntil })
      return visit
    },
  }
}

export const lessons = {
  values: "/learn/rust-fundamentals/types-and-values",
  arithmetic: "/learn/rust-fundamentals/arithmetic-and-fibonacci",
} as const

export const step = (lesson: keyof typeof lessons, id: string) => `${lessons[lesson]}?step=${id}`

/**
 * React has taken the server's page over, and clicks and keys are heard. The network is idle before that on a
 * slow machine, in WebKit on any.
 */
export const live = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => {
    // The app's own mark of a button that does not listen yet (components/ui/button.tsx).
    if (document.querySelector(".arriving") !== null) return false
    // A licence text or an answer of the server: nothing there comes alive.
    if (document.querySelector('script[type="module"][src^="/assets/"]') === null) return true
    // Not every page has a button below its header. React puts its own keys on each element it has taken over.
    const content = document.querySelector("main")
    return content !== null && Object.keys(content).some((key) => key.startsWith("__reactProps$"))
  })
}

/**
 * Every way to another page waits until the next one is alive, so that what a test does next is heard on a machine
 * of any speed. A test that means to be early says with `waitUntil` what it waits for, and gets just that.
 *
 * Only a new document has to come alive. A change within the app, as back and forward often are, answers with
 * `null`, and a look at the page after one would only move what the test does next.
 */
const waitForLife = (page: Page): void => {
  const after = async <A>(went: Promise<A>, waitUntil: Waited): Promise<A> => {
    const answer = await went
    if (answer !== null && waitUntil === undefined) await live(page)
    return answer
  }
  const goto = page.goto.bind(page)
  const reload = page.reload.bind(page)
  const goBack = page.goBack.bind(page)
  const goForward = page.goForward.bind(page)
  page.goto = (url, options) => after(goto(url, options), options?.waitUntil)
  page.reload = (options) => after(reload(options), options?.waitUntil)
  page.goBack = (options) => after(goBack(options), options?.waitUntil)
  page.goForward = (options) => after(goForward(options), options?.waitUntil)
}

/**
 * An exercise's editor is made anew once the learner's saved files are read, and only the new one starts
 * in the code. What is measured before that is measured on an editor that is about to be gone.
 */
export const savedFilesAreIn = (page: Page) => page.locator("[data-start] .cm-content").first().waitFor()

/** Goes to another step of the lesson with the bar at the bottom. */
export const openStep = (page: Page, title: string): Promise<void> =>
  page
    .getByRole("navigation", { name: "Lesson progress" })
    .getByRole("link", { name: new RegExp(`^Step \\d+: ${title}, `) })
    .click()

/** Turns Vim mode on or off as a learner does: in the settings, in another tab of the same browser. */
export const setVim = async (page: Page, on: boolean): Promise<void> => {
  const settings = await page.context().newPage()
  await settings.goto(new URL("/settings", page.url()).href)
  const vim = settings.getByRole("switch", { name: "Vim mode" })
  expect(await vim.getAttribute("aria-checked")).toBe(String(!on))
  const saved = settings.waitForResponse((response) => response.request().postData()?.includes("vimMode") ?? false)
  await vim.click()
  expect((await saved).status()).toBe(200)
  await settings.close()
}

/** Opens the account menu and chooses in it. */
export const fromAccountMenu = async (page: Page, name: string): Promise<void> => {
  await page.getByRole("button", { name: "Account" }).click()
  await page.getByRole("menuitem", { name, exact: true }).click()
}

/** An exercise as a learner sees it. */
export const exercise = (page: Page) => {
  const code = page.getByRole("region", { name: "Your code" })
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  return {
    editor: code.getByRole("textbox"),
    output: code.getByRole("region", { name: "Output" }),
    /** Each check, how it went, and why. */
    checks: page.getByRole("region", { name: "Checks" }),
    /** The one sentence that says how it went. */
    status: code.getByRole("region", { name: "Output" }).getByRole("status"),
    run: button("Run"),
    check: button("Check"),
    stop: button("Stop"),
    /** There once the step is done. Until then the way on is called only "Next". */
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
