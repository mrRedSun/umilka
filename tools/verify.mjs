// node tools/verify.mjs a: behaviour, not looks. Prints one line per check.
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const id = process.argv[2]
const url = new URL(`../${id}/index.html`, import.meta.url).href
const b = await chromium.launch({ timeout: 20000 })
const say = (ok, what, more = "") => console.log(`${id} ${ok ? "ok  " : "FAIL"} ${what} ${more}`)
const open = async (hash, options = {}) => {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 }, ...options })
  p.setDefaultTimeout(5000)
  p.noise = []
  p.on("console", (m) => ["error", "warning"].includes(m.type()) && p.noise.push(m.text()))
  p.on("pageerror", (e) => p.noise.push(e.message))
  p.on("request", (r) => { if (!/^(data:|blob:)/.test(r.url()) && !r.url().startsWith(url)) p.noise.push(`request ${r.url()}`) })
  await p.goto(`${url}#${hash}`)
  await p.waitForTimeout(700)
  return p
}
const act = (p) => p.evaluate(() => document.querySelector("#f5 .js-next.btn-main") ? "next" : document.querySelector(".js-check").dataset.act)
const type = async (p) => { await p.focus("#ed textarea"); await p.keyboard.press("c"); await p.keyboard.press("w"); await p.keyboard.type("fib(n - 2)"); await p.keyboard.press("Escape") }
const jobs = [
  async () => { // keyboard only, from the failing state to the finished lesson
    const p = await open("exercise?bare=1&q=3")
    await p.keyboard.press("Control+Shift+Enter"); await p.waitForTimeout(1700)
    say(await act(p) === "check", "wrong code does not pass")
    await type(p); await p.keyboard.press("Control+Shift+Enter"); await p.waitForTimeout(1900)
    say(await act(p) === "next", "right code passes")
    await p.keyboard.press("Control+Shift+Enter"); await p.waitForTimeout(700)
    say(await p.evaluate(() => U.state.view) === "quiz", "keyboard reaches the quiz")
    await p.focus(".opt >> nth=0"); await p.keyboard.press("Space"); await p.focus(".js-q"); await p.keyboard.press("Enter"); await p.waitForTimeout(700)
    if (id !== "c2") await p.focus(".js-q"); await p.keyboard.press("Enter"); await p.waitForTimeout(1500)
    say(await p.locator("#fin").count() === 1, "keyboard finishes the lesson")
    say(!p.noise.length, "no errors, CSP reports or requests", p.noise.join(" | ").slice(0, 300))
  },
  async () => { // typing during a check drops it
    const p = await open("exercise?bare=1")
    await p.keyboard.press("Control+Shift+Enter"); await p.waitForTimeout(480)
    await type(p); await p.waitForTimeout(1500)
    const left = await p.evaluate(() => [...document.querySelectorAll("[data-is]")].filter((e) => e.offsetParent && e.dataset.is !== "todo").length)
    say(left === 0, "typing during a check cancels it", `${left} results left`)
    await p.keyboard.press("Control+Shift+Enter"); await p.waitForTimeout(150); await p.keyboard.press("Control+Shift+Enter"); await p.waitForTimeout(1900)
    say(await act(p) === "next", "pressing Check twice still ends once and passes")
  },
  async () => { // reduced motion
    const p = await open("exercise?bare=1", { reducedMotion: "reduce" })
    await type(p); await p.keyboard.press("Control+Shift+Enter"); await p.waitForTimeout(1900)
    const moving = await p.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && (a.effect.getComputedTiming().duration > 130)).length)
    say(await act(p) === "next" && moving === 0, "reduced motion: passes, nothing keeps moving", `${moving} running`)
  },
  async () => { // idle pages do not animate
    const p = await open("home?bare=1"); await p.waitForTimeout(900)
    const n = await p.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)
    say(n === 0, "nothing animates on an idle page", `${n} running`)
  },
  async () => { // splits, with mouse and keys
    for (const width of [1440, 1920]) {
      const p = await open("exercise?bare=1", { viewport: { width, height: 1000 } })
      for (const s of await p.locator(".split:visible").all()) {
        const was = await s.boundingBox(), x = (await s.getAttribute("aria-orientation")) === "vertical"
        await p.mouse.move(was.x + was.width / 2, was.y + was.height / 2); await p.mouse.down(); await p.mouse.move(was.x + was.width / 2 - 60, was.y + was.height / 2 - 60, { steps: 4 }); await p.mouse.up()
        const now = await s.boundingBox(), moved = x ? was.x - now.x : was.y - now.y
        await s.focus(); await p.keyboard.press(x ? "ArrowRight" : "ArrowDown"); await p.waitForTimeout(260)
        const key = await s.boundingBox()
        say(Math.abs(moved - 60) < 3 && (x ? key.x !== now.x : key.y !== now.y), `${width}: ${await s.getAttribute("aria-label")}`, `drag moved ${Math.round(moved)} px`)
      }
      say(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: no sideways scroll after dragging`)
    }
  },
  async () => { // focus is visible on everything that takes it
    for (const view of ["home", "course", "explainer", "exercise", "quiz"]) {
      const p = await open(`${view}?bare=1`), bare = new Set()
      await p.evaluate(() => document.activeElement?.blur())
      for (let i = 0; i < 26; i += 1) {
        await p.keyboard.press("Tab")
        const r = await p.evaluate(() => { const e = document.activeElement; if (!e || e === document.body || e.closest(".ed,#proto") || e.id === "flt") return ""; const s = getComputedStyle(e); return s.outlineStyle === "none" && !e.classList.contains("split") ? e.className || e.tagName : "" })
        if (r) bare.add(r)
        if (await p.evaluate(() => document.activeElement?.tagName === "TEXTAREA")) { await p.keyboard.press("Escape"); await p.keyboard.press("Escape") }
      }
      say(!bare.size, `${view}: focus is visible`, [...bare].join(", "))
    }
  },
]
const done = await Promise.allSettled(jobs.map((j) => j()))
for (const r of done) if (r.status === "rejected") say(false, "script", r.reason.message.slice(0, 300))
await b.close()
