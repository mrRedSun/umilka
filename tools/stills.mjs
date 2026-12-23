// node tools/stills.mjs a: every screen at 390, 1440 and 1920 px into screens/, light and dark.
// c2 at all six widths, and at 1440 also blurred by 8 px
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const id = process.argv[2], url = new URL(`../${id}/index.html`, import.meta.url).href, dir = new URL("../screens/", import.meta.url).pathname
mkdirSync(dir, { recursive: true })
const b = await chromium.launch({ timeout: 20000 })
const sizes = id === "c2" ? [[390, 844], [820, 1180], [1280, 720], [1440, 900], [1920, 1080], [2560, 1440]] : [[390, 844], [1440, 900], [1920, 1080]]
await Promise.all(sizes.flatMap(([w, h]) => [[w, h, "light"], [w, h, "dark"]]).map(async ([w, h, theme]) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: "reduce" })
  for (const v of ["home", "course", "explainer", "exercise", "quiz"]) { await p.goto("about:blank"); await p.goto(`${url}#${v}?bare=1`); await p.waitForTimeout(500); await p.screenshot({ path: `${dir}${id}-${v}-${w}-${theme}.png` })
    if (id === "c2" && w === 1440 && theme === "light") { await p.evaluate(() => { document.documentElement.style.filter = "blur(8px)" }); await p.screenshot({ path: `${dir}${id}-${v}-${w}-blur.png` }) } }
}))
await b.close()
