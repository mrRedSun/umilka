/**
 * `TEST_LATE_START=1500 pnpm check:e2e` starts React that many milliseconds late in every page, as a slow machine
 * would. The page loads and is shown as ever: only the app's entry module waits before it runs. A test that passes
 * only without it acts before the page listens. A test that holds the scripts back itself decides alone when they
 * run.
 */
import type { BrowserContext, Page } from "playwright"

const parse = (text: string): number => {
  const late = Number(text)
  if (!Number.isInteger(late) || late < 0) throw new Error(`TEST_LATE_START=${text}: it is a number of milliseconds`)
  return late
}

const late = parse(process.env.TEST_LATE_START || "0")

/** The one script a document brings. What runs after it, it asks for itself. */
const entry = "**/assets/index-*.js"

export const startLate = async (context: BrowserContext): Promise<void> => {
  if (late === 0) return
  await context.route(entry, async (route) => {
    try {
      const response = await route.fetch()
      const { "content-encoding": _, "content-length": __, ...headers } = response.headers()
      const wait = `await new Promise((start) => setTimeout(start, ${late}))`
      await route.fulfill({ response, headers, body: `${wait}\n${await response.text()}` })
    } catch (error) {
      // A test may end, or leave a page, while its script is still on the way.
      if (!route.request().frame().page().isClosed()) throw error
    }
  })
}

/**
 * The app of this page does not start until the caller says so, however long the test takes: for what a learner
 * does before the page is alive. It is for a page that has not had the app yet, as `arrange` of `visit` gets it:
 * WebKit keeps a script that it has had and does not ask for it again. The test goes there with
 * `waitUntil: "commit"`.
 */
export const holdStart = async (page: Page): Promise<() => void> => {
  let start = () => {}
  const started = new Promise<void>((resolve) => {
    start = resolve
  })
  await page.route(entry, async (route) => {
    await started
    await route.fallback()
  })
  return start
}
