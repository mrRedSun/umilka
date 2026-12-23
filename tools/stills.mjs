// node tools/stills.mjs a: every screen at 390, 1440 and 1920 px into screens/, light and dark
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const id = process.argv[2], url = new URL(`../${id}/index.html`, import.meta.url).href, dir = new URL("../screens/", import.meta.url).pathname
mkdirSync(dir, { recursive: true })
const b = await chromium.launch({ timeout: 20000 })
await Promise.all([[390, 844, "light"], [390, 844, "dark"], [1440, 900, "light"], [1440, 900, "dark"], [1920, 1080, "light"], [1920, 1080, "dark"]].map(async ([w, h, theme]) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: "reduce" })
  for (const v of ["home", "course", "explainer", "exercise", "quiz"]) { await p.goto("about:blank"); await p.goto(`${url}#${v}?bare=1`); await p.waitForTimeout(500); await p.screenshot({ path: `${dir}${id}-${v}-${w}-${theme}.png` }) }
}))
await b.close()
