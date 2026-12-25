/** The engine `pnpm check:browser` and `pnpm check:e2e` drive: `TEST_BROWSER`, Chromium unless it says otherwise. */
import { type BrowserType, chromium, firefox, type LaunchOptions, webkit } from "playwright"

const engines = { chromium, firefox, webkit } satisfies Record<string, BrowserType>
export type Engine = keyof typeof engines

const asked = process.env.TEST_BROWSER || "chromium"
if (!Object.hasOwn(engines, asked)) throw new Error(`TEST_BROWSER=${asked}: it is chromium, firefox or webkit`)

export const engine = asked as Engine

export const launch = (options?: LaunchOptions) => engines[engine].launch(options)
