/** The engine `pnpm check:browser` and `pnpm check:e2e` drive: `TEST_BROWSER`, Chromium unless it says otherwise. */
import { type BrowserType, chromium, firefox, type LaunchOptions, webkit } from "playwright"

const engines = { chromium, firefox, webkit } satisfies Record<string, BrowserType>
export type Engine = keyof typeof engines

const isEngine = (name: string): name is Engine => Object.hasOwn(engines, name)
const parse = (name: string): Engine => {
  if (!isEngine(name)) throw new Error(`TEST_BROWSER=${name}: it is chromium, firefox or webkit`)
  return name
}

export const engine = parse(process.env.TEST_BROWSER || "chromium")

/** In px. Firefox and WebKit lay out on a finer or coarser grid than the boxes are read on. */
export const rounding = engine === "chromium" ? 0 : 0.01

/**
 * What another engine prints of a page with nothing wrong on it, and Chromium has no such line for. Only
 * these sentences are let through: any other warning still fails a test.
 */
const advice: Record<Engine, ReadonlyArray<string>> = {
  chromium: [],
  firefox: [
    // Something on the page moves as it is scrolled.
    "This site appears to use a scroll-linked positioning effect",
    // A page changed without a load asks for its fonts again, which it has.
    "preloaded with link preload was not used within a few seconds",
    // Playwright's own script measuring a page that is still loading.
    "Layout was forced before the page was fully loaded",
    // The tests' identity provider sends the browser on at once, so nobody has ever used its page.
    "has been classified as a bounce tracker",
  ],
  webkit: [
    // The pages send Cross-Origin-Opener-Policy alone: nothing here needs isolation.
    "This document is not cross-origin isolated",
    // A test held the page's code back, or left the page, so what was fetched ahead was never run.
    "was preloaded using link preload but not used within a few seconds",
  ],
}
export const isAdvice = (complaint: string) => advice[engine].some((sentence) => complaint.includes(sentence))

/**
 * What each browser says about a page change that lost only its fade. The next page came before the last one
 * had faded in, or the browser's own drawing got no processor for 4 s: the update itself waits for nothing
 * (slow-page-change.test.ts).
 */
const lostFades: Record<Engine, ReadonlyArray<string>> = {
  chromium: [
    "Transition was skipped. New ViewTransition started",
    "Transition was aborted because of timeout in DOM update. DOM update timed out",
  ],
  firefox: ["Skipped ViewTransition due to another transition starting"],
  webkit: [
    "AbortError: Old view transition aborted by new view transition.",
    "TimeoutError: View transition update callback timed out.",
  ],
}
export const isLostFade = (message: string, browser: Engine = engine): boolean => lostFades[browser].includes(message)

export const launch = (options?: LaunchOptions) => engines[engine].launch(options)
