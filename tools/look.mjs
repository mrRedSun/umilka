// node tools/look.mjs c2 [widths] [themes] [views]: every screen at every width at the same time, into shots/look/.
// Also saves a blurred copy of each (8 px), to see whether the areas survive a squint.
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const [id, widths = "390,820,1280,1440,1920,2560", themes = "light", only = "home,course,explainer,exercise,quiz"] = process.argv.slice(2)
const heights = { 390: 844, 820: 1180, 1280: 720, 1440: 900, 1920: 1080, 2560: 1440 }
const url = new URL(`../${id}/index.html`, import.meta.url).href, dir = new URL("../shots/look/", import.meta.url).pathname
mkdirSync(dir, { recursive: true })
const b = await chromium.launch({ timeout: 20000 })
await Promise.all(widths.split(",").flatMap((w) => themes.split(",").map(async (theme) => {
  const p = await b.newPage({ viewport: { width: +w, height: heights[w] }, colorScheme: theme, reducedMotion: "reduce" })
  p.on("pageerror", (e) => console.log(w, "pageerror:", e.message))
  p.on("console", (m) => m.type() === "error" && console.log(w, "console:", m.text()))
  for (const v of only.split(",")) {
    await p.goto("about:blank"); await p.goto(`${url}#${v}?bare=1`); await p.waitForTimeout(450)
    await p.screenshot({ path: `${dir}${id}-${v}-${w}-${theme}.png` })
    if (w === "1440") { await p.evaluate(() => { document.documentElement.style.filter = "blur(8px)" }); await p.screenshot({ path: `${dir}${id}-${v}-${w}-${theme}-blur.png` }) }
  }
})))
await b.close()
