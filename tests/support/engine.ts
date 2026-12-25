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

export const launch = (options?: LaunchOptions) => engines[engine].launch(options)
