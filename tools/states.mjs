// node tools/states.mjs a light 1440 900 [check quiz menus rest]: plays each part at the same time,
// one page each, and saves a picture of every state into shots/
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const [id, theme = "light", w = 1440, h = 900, ...only] = process.argv.slice(2)
const url = new URL(`../${id}/index.html`, import.meta.url).href
const parts = {
  async check({ p, open, shot }) {
    await open("exercise")
    await p.click(".js-check"); await p.waitForTimeout(1500); await shot("fail")
    await p.click(".js-hint"); await p.waitForTimeout(350)
    await p.evaluate("U.fix()"); await p.waitForTimeout(80)
    await p.click(".js-check"); await p.waitForTimeout(560); await shot("mid"); await p.waitForTimeout(1100); await shot("pass")
    await p.click(id === "c2" ? "#f5 .js-next" : ".js-check"); await p.waitForTimeout(110); await shot("step-mid")
  },
  async quiz({ p, open, shot }) {
    await open("quiz")
    const pick = (i) => p.click(`.opt >> nth=${i}`)
    await pick(1); await p.click(".js-q"); await p.waitForTimeout(500); await shot("wrong")
    await pick(2); await p.click(".js-q"); await p.waitForTimeout(500); await shot("right")
    await p.click(".js-q"); await p.waitForTimeout(400); await pick(1); await p.click(".js-q"); await p.waitForTimeout(350); await p.click(".js-q"); await p.waitForTimeout(400)
    await shot("q3"); await pick(0); await p.click(".js-q"); await p.waitForTimeout(id === "c2" ? 900 : 350); if (id === "c2") await shot("quiz-done"); await p.click(id === "c2" ? "#f6 .js-next" : ".js-q")
    await p.waitForTimeout(260); await shot("fin-mid"); await p.waitForTimeout(1600); await shot("fin")
  },
  async menus({ p, open, shot }) {
    await open("exercise")
    await p.keyboard.press("Control+k"); await p.waitForTimeout(350); await shot("palette")
    await p.keyboard.type("slice"); await p.waitForTimeout(200); await shot("palette-q"); await p.keyboard.press("Escape")
    await p.click(".me-btn:visible"); await p.waitForTimeout(400); await shot("menu")
    await p.click("[data-act=settings]:visible"); await p.waitForTimeout(400); await shot("settings"); await p.keyboard.press("Escape")
    await p.click("[data-act=credits]:visible"); await p.waitForTimeout(400); await shot("credits")
  },
  async rest({ p, open, shot }) {
    await open("explainer"); await p.hover(":is(.facts,.parts) li:nth-child(5) button"); await p.waitForTimeout(400); await shot("lens")
    await p.goto("about:blank"); await p.goto(`${url}#course`); await p.waitForTimeout(400); await p.click("#p-load"); await p.waitForTimeout(500); await shot("loading")
  },
}
const b = await chromium.launch({ timeout: 20000 })
const results = await Promise.allSettled(Object.entries(parts).filter(([n]) => !only.length || only.includes(n)).map(async ([name, play]) => {
  const p = await b.newPage({ viewport: { width: +w, height: +h }, colorScheme: theme })
  p.setDefaultTimeout(5000)
  p.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log(name, "console:", m.text()))
  p.on("pageerror", (e) => console.log(name, "pageerror:", e.message))
  await play({
    p,
    shot: (n) => p.screenshot({ path: `shots/${id}-st-${n}.png` }),
    open: async (hash) => { await p.goto(`${url}#${hash}?bare=1`); await p.waitForTimeout(500) },
  }).catch((e) => { throw Error(`${name}: ${e.message.split("\n").slice(0, 4).join(" ")}`) })
}))
for (const r of results) if (r.status === "rejected") { console.log(r.reason.message); process.exitCode = 1 }
await b.close()
