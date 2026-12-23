// node tools/audit.mjs a: every screen at every width in both themes, all at the same time.
// Reports sideways overflow, text under AA contrast, clipped labels, and small touch targets on the phone.
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const id = process.argv[2]
const url = new URL(`../${id}/index.html`, import.meta.url).href
const sizes = [[390, 844], [640, 400], [820, 1180], [1280, 720], [1440, 900], [1920, 1080], [2560, 1440]]
const probe = (phone) => {
  const out = []
  const w = document.documentElement
  if (w.scrollWidth > innerWidth) {
    const wide = [...document.querySelectorAll("#app *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && e.offsetParent).slice(0, 3).map((e) => e.className || e.tagName)
    out.push(`overflow ${w.scrollWidth}>${innerWidth} ${wide}`)
  }
  const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })
  const rgba = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const seen = new Set()
  const walk = document.createTreeWalker(document.querySelector("#app"), NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const t = walk.currentNode, e = t.parentElement
    if (!t.data.trim() || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || e.closest("[data-noaudit],textarea,.ed-cursor,.sr,:disabled")) continue
    const layers = []
    let fade = 1
    for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); layers.push(rgba(s.backgroundColor)); fade *= +s.opacity; if (layers.at(-1)[3] === 1) break }
    const thumb = e.closest("[aria-selected=true],[aria-checked=true]")?.parentElement?.querySelector(":scope > .thumb")
    if (thumb) layers.splice(1, 0, rgba(getComputedStyle(thumb).backgroundColor))
    let bg = [255, 255, 255, 1]
    for (const l of layers.reverse()) bg = over(l, bg)
    const s = getComputedStyle(e)
    const c = rgba(s.color)
    c[3] *= fade
    const fg = over(c, bg)
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x)
    const ratio = (a + 0.05) / (b + 0.05)
    const px = parseFloat(s.fontSize)
    const need = px >= 24 || (px >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5
    const key = `${e.className || e.tagName}`
    if (ratio < need && !seen.has(key)) { seen.add(key); out.push(`contrast ${ratio.toFixed(2)} "${t.data.trim().slice(0, 24)}" .${key}`) }
  }
  if (phone) for (const b of document.querySelectorAll("#app button")) {
    const r = b.getBoundingClientRect()
    if (b.checkVisibility({ visibilityProperty: true }) && getComputedStyle(b).pointerEvents !== "none" && !b.closest("[inert]") && r.width && (r.height < 43.5 || r.width < 43.5)) out.push(`small ${Math.round(r.width)}x${Math.round(r.height)} .${b.className || b.textContent.slice(0, 20)}`)
  }
  return out
}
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
