// node tools/rules.mjs c2 [quiet]: issue 47's rules, measured in every screen and state, at six widths, light and dark.
// Text sizes besides code (at most 3, in range), exactly one filled button, states in words, line length,
// nothing cut off, contrast, touch targets. Prints what breaks and a table of what it measured.
import { createRequire } from "node:module"
import { probe } from "./probe.mjs"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const id = process.argv[2] ?? "c2", url = new URL(`../${id}/index.html`, import.meta.url).href
const sizes = [[390, 844], [820, 1180], [1280, 720], [1440, 900], [1920, 1080], [2560, 1440]]

const measure = () => {
  const out = [], shown = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.closest("[inert]")
  const top = document.querySelector("dialog[open]") ?? document.querySelector("#fin") ?? document.querySelector(".me.is-open .me-menu") ?? document.querySelector("#app")
  const text = [], walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (walk.currentNode.data.trim() && shown(e) && !e.closest("code,pre,.ed,.ed-status,.sr,textarea")) text.push(e) }
  const px = [...new Set(text.map((e) => Math.round(parseFloat(getComputedStyle(e).fontSize) * 10) / 10))].sort((a, b) => a - b)
  if (px.length > 3) out.push(`${px.length} text sizes: ${px}`)
  if (px.some((n) => !((n >= 16 && n <= 18) || (n >= 20 && n <= 24) || (n >= 32 && n <= 40)))) out.push(`text size out of range: ${px}`)
  const code = [...new Set([...top.querySelectorAll("pre,.ed-tx")].filter(shown).map((e) => parseFloat(getComputedStyle(e).fontSize)))]
  if (code.some((n) => n < 15 || n > 17)) out.push(`code size ${code}`)
  const filled = [...(document.querySelector("#fin") ?? document.querySelector("#app")).querySelectorAll(".btn-main")].filter(shown)
  if (filled.length !== 1) out.push(`${filled.length} filled buttons: ${filled.map((e) => e.textContent.trim())}`)
  for (const e of document.querySelectorAll(".st")) if (shown(e) && !(e.querySelector("svg") && e.textContent.trim())) out.push("a state without icon or word")
  for (const e of document.querySelectorAll(".segs")) if (shown(e) && !/\d+ of \d+/.test(e.parentElement.textContent)) out.push("stitches without a count")
  for (const e of new Set(text)) {
    if (e.closest(".ed,.sr")) continue
    const r = document.createRange()
    r.selectNodeContents(e)
    const box = r.getBoundingClientRect(), what = `"${e.textContent.trim().slice(0, 30)}"`
    if (box.left < -1 || box.right > innerWidth + 1) out.push(`off the page: ${what}`)
    for (let x = e; x && x !== document.body; x = x.parentElement) {
      const o = getComputedStyle(x), q = x.getBoundingClientRect()
      if ((x.matches("button") || ["hidden", "clip"].includes(o.overflowX)) && (box.right > q.right + 1 || box.left < q.left - 1)) { out.push(`cut off: ${what} by ${x.className || x.tagName}`); break }
    }
  }
  const bar = [...document.querySelectorAll(".top>*,.foot>:not(canvas)")].filter((e) => shown(e) && e.offsetParent).map((e) => [e, e.getBoundingClientRect()])
  for (const [i, [e, a]] of bar.entries()) for (const [f, b] of bar.slice(i + 1)) if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`overlap: ${e.className} and ${f.className}`)
  let chars = 0
  for (const e of document.querySelectorAll(".prose p,.lead,.opt .say")) {
    if (!shown(e) || !e.textContent.trim()) continue
    const r = document.createRange(), rows = new Map(), w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    while (w.nextNode()) for (let i = 0; i < w.currentNode.length; i += 1) { r.setStart(w.currentNode, i); r.setEnd(w.currentNode, i + 1); const y = Math.round(r.getBoundingClientRect().bottom / 12); rows.set(y, (rows.get(y) ?? 0) + 1) }
    chars = Math.max(chars, ...rows.values())
  }
  if (chars > 78) out.push(`line of ${chars} characters`)
  return { out, px, code, chars, main: filled[0]?.textContent.trim().replace(/\s+/g, " ") }
}
const states = {
  home: async () => {}, course: async () => {}, explainer: async () => {}, exercise: async () => {}, quiz: async () => {},
  "home loading": async (p) => { await p.evaluate(() => { document.documentElement.dataset.loading = "" }) },
  "exercise loading": async (p) => { await p.evaluate(() => { document.documentElement.dataset.loading = "" }) },
  "course, all open": async (p) => { await p.evaluate(() => document.querySelectorAll(".mod h3 [aria-expanded=false]").forEach((e) => e.click())); await p.waitForTimeout(400) },
  "exercise running": async (p) => { await p.click(".js-check"); await p.waitForTimeout(120) },
  "exercise failed": async (p) => { await p.click(".js-check"); await p.waitForTimeout(1700) },
  "exercise hints": async (p) => { await p.click(".js-hint"); await p.click(".js-hint") },
  "exercise does not compile": async (p) => { await p.evaluate(() => D.editor.set("fn fib(n: u32) -> u32 {\n    n +\n}\n", 0)); await p.click(".js-run"); await p.waitForTimeout(600) },
  "exercise passed": async (p) => { await p.evaluate("U.fix()"); await p.click(".js-check"); await p.waitForTimeout(2000) },
  "quiz chosen": async (p) => { await p.click(".opt >> nth=1") },
  "quiz wrong": async (p) => { await p.click(".opt >> nth=1"); await p.click(".js-q"); await p.waitForTimeout(700) },
  "quiz right": async (p) => { await p.click(".opt >> nth=2"); await p.click(".js-q"); await p.waitForTimeout(700) },
  "quiz done": async (p) => { for (const [i, a] of [2, 1, 0].entries()) { await p.click(`.opt >> nth=${a}`); await p.click(".js-q"); await p.waitForTimeout(150); if (i < 2) await p.click(".js-q") } await p.waitForTimeout(800) },
  "quiz finished": async (p) => { await states["quiz done"](p); await p.click("#f6 .js-next"); await p.waitForTimeout(1200) },
  "exercise steps menu": async (p) => { await p.click("#f5 .steps-btn"); await p.waitForTimeout(250) },
  "home account menu": async (p) => { await p.click(".me-btn:visible"); await p.waitForTimeout(250) },
  "home settings": async (p) => { await p.click(".me-btn:visible"); await p.click("[data-act=settings]:visible"); await p.waitForTimeout(300) },
  "home palette": async (p) => { await p.click(".find:visible"); await p.waitForTimeout(300) },
  "quiz sources": async (p) => { await p.click("[data-act=credits]:visible"); await p.waitForTimeout(300) },
}
const b = await chromium.launch({ timeout: 20000 })
const table = new Map()
let bad = 0, runs = 0
await Promise.all(["light", "dark"].flatMap((theme) => sizes.flatMap(([w, h]) => [0, 1].map(async (half) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: "reduce" })
  p.setDefaultTimeout(4000)
  p.on("pageerror", (e) => { bad += 1; console.log("pageerror:", e.message) })
  for (const [name, play] of Object.entries(states).filter((_, i) => i % 2 === half)) {
    await p.goto("about:blank"); await p.goto(`${url}#${name.split(/[ ,]/)[0]}?bare=1`); await p.waitForTimeout(250)
    try { await play(p) } catch (e) { bad += 1; console.log(theme, w, name, "script:", e.message.split("\n")[0]); continue }
    // The lasting look is measured: a page that has not drawn a frame yet still shows the start of a fade.
    await p.evaluate(() => { for (const a of document.getAnimations()) if (a.effect.getComputedTiming().endTime !== Infinity) a.finish() })
    const m = await p.evaluate(measure), lines = [...m.out, ...(/loading/.test(name) ? [] : await p.evaluate(probe, w === 390))]
    runs += 1
    for (const l of new Set(lines)) { bad += 1; console.log(theme, w, `${name}:`, l) }
    if (theme === "light") table.set(`${name}|${w}`, m)
  }
}))))
await b.close()
if (process.argv[3] !== "quiet") for (const v of ["home", "course", "explainer", "exercise", "exercise passed", "quiz", "quiz done", "quiz finished"]) console.log(v.padEnd(16), sizes.map(([w]) => { const m = table.get(`${v}|${w}`); return m ? `${w}: ${m.px.join("/")} code ${m.code[0] ?? "-"} line ${m.chars}` : "" }).join(" | "), "| filled:", table.get(`${v}|1440`)?.main)
console.log(`${runs} screens and states measured, ${bad ? `${bad} problems` : "clean"}`)
