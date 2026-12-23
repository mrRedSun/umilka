// node tools/overview.mjs a: takes the 2x pictures and lays them out as a.png and a-wide.png
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const id = process.argv[2]
const root = new URL("..", import.meta.url).pathname
const dir = `${root}tmp/`
mkdirSync(dir, { recursive: true })
const b = await chromium.launch({ timeout: 20000 })
const take = async (name, view, w, h, theme, scale, play) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale, colorScheme: theme })
  p.on("pageerror", (e) => console.log("pageerror:", e.message))
  await p.goto(`file://${root}${id}/index.html#${view}?bare=1`)
  await p.waitForTimeout(700)
  if (play) { await p.evaluate(play); await p.waitForTimeout(1700) }
  await p.waitForTimeout(400)
  await p.screenshot({ path: `${dir}${id}-${name}.png` })
  await p.close()
}
await Promise.all([
  take("ex", "exercise", 1440, 900, "light", 2, "D.check()"),
  take("home", "home", 1440, 900, "light", 1.4), take("course", "course", 1440, 900, "dark", 1.4),
  take("xp", "explainer", 1440, 900, "light", 1.4), take("quiz", "quiz", 1440, 900, "dark", 1.4, "document.querySelectorAll('.opt')[2].click();document.querySelector('.js-q').click()"),
  take("phone", "exercise", 390, 844, "dark", 2, "D.check()"),
  take("w-ex", "exercise", 1920, 1080, "dark", 1.4, "U.fix();D.check()"), take("w-xp", "explainer", 1920, 1080, "light", 1.4), take("w-home", "home", 2560, 1440, "light", 1.4),
])
const sheet = async (out, w, h, items, scale) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale })
  await p.goto(`file://${root}${id}/index.html`)
  await p.goto("about:blank")
  const { readFileSync } = await import("node:fs")
  await p.setContent(`<style>body{margin:0;background:#8b9296;position:relative}img{position:absolute;border-radius:8px;box-shadow:0 10px 30px rgb(0 0 0/.3)}</style>${items.map(([n, x, y, iw]) => `<img src="data:image/png;base64,${readFileSync(`${dir}${id}-${n}.png`).toString("base64")}" style="left:${x}px;top:${y}px;width:${iw}px">`).join("")}`)
  await p.waitForTimeout(500)
  await p.screenshot({ path: `${root}${out}` })
}
await sheet(`${id}.png`, 1920, 1306, [["ex", 24, 24, 1240], ["home", 1288, 24, 608], ["course", 1288, 419, 608], ["xp", 24, 823, 734], ["quiz", 782, 823, 734], ["phone", 1662, 823, 213]], 2)
await sheet(`${id}-wide.png`, 1920, 1692, [["w-ex", 24, 24, 924], ["w-xp", 972, 24, 924], ["w-home", 24, 568, 1872]], 2)
await b.close()
