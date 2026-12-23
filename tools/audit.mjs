// node tools/audit.mjs a: every screen at every width in both themes, all at the same time.
// Reports sideways overflow, text under AA contrast, clipped labels, and small touch targets on the phone.
import { createRequire } from "node:module"
import { probe } from "./probe.mjs"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const id = process.argv[2]
const url = new URL(`../${id}/index.html`, import.meta.url).href
const sizes = [[390, 844], [640, 400], [820, 1180], [1280, 720], [1440, 900], [1920, 1080], [2560, 1440]]
const b = await chromium.launch({ timeout: 20000 })
let bad = 0
await Promise.all(["light", "dark"].flatMap((theme) => sizes.map(async ([w, h]) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: "reduce" })
  p.on("pageerror", (e) => console.log("pageerror:", e.message))
  await p.goto(`${url}#home?bare=1`)
  for (const view of ["home", "course", "explainer", "exercise", "quiz"]) {
    await p.evaluate((v) => U.go(v), view)
    await p.waitForTimeout(250)
    for (const line of await p.evaluate(probe, w === 390)) { bad += 1; console.log(theme, w, view, line) }
  }
  await p.close()
})))
console.log(bad ? `${bad} problems` : "clean")
await b.close()
