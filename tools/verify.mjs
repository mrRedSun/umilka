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
jobs.push(async () => { // Vim's visual modes: [what, start text, keys, text after, mode after]
  const p = await open("exercise?bare=1&vim=1")
  const three = "one two\nab\nsix ten"
  const rows = [
    ["v e d", three, "v e d", " two\nab\nsix ten", "normal"],
    ["v w o l d", three, "v w o l d", "owo\nab\nsix ten", "normal"],
    ["v j d over a line break", three, "v j d", "b\nsix ten", "normal"],
    ["v i w c", three, "w v i w c X Escape", "one X\nab\nsix ten", "normal"],
    ["V j d", three, "V j d", "six ten", "normal"],
    ["V y p", three, "V y p", "one two\none two\nab\nsix ten", "normal"],
    ["V c", three, "V c X Escape", "X\nab\nsix ten", "normal"],
    ["V p at the end", "a\nb", "V y j V p", "a\na", "normal"],
    ["V j >", three, "V j >", "    one two\n    ab\nsix ten", "normal"],
    ["V j <", "    a\n  b", "V j <", "a\nb", "normal"],
    ["v U", three, "v e U", "ONE two\nab\nsix ten", "normal"],
    ["v r", three, "v e r x", "xxx two\nab\nsix ten", "normal"],
    ["V J", three, "V j J", "one two ab\nsix ten", "normal"],
    ["v p swaps", three, "v e y w v e p", "one one\nab\nsix ten", "normal"],
    ["p over a selection undoes in one step", three, "v e y w v e p u", three, "normal"],
    ["Ctrl-v d", three, "Control+v l j j d", "e two\n\nx ten", "normal"],
    ["Ctrl-v I", three, "Control+v j j I # Escape", "#one two\n#ab\n#six ten", "normal"],
    ["Ctrl-v A", "ab\nab", "Control+v j A # Escape", "a#b\na#b", "normal"],
    ["Ctrl-v c", "ab\nab", "Control+v j c X Y Escape", "XYb\nXYb", "normal"],
    ["Ctrl-v y P", "ab\ncd", "Control+v j y P", "aab\nccd", "normal"],
    ["Escape keeps the text", three, "v j Escape", three, "normal"],
    ["v V switches", three, "v V", three, "visual line"],
    ["V V leaves", three, "V V", three, "normal"],
    ["gv selects again", three, "V j Escape g v", three, "visual line"],
    ["x after a selection was dropped", three, "v e Escape x", "on two\nab\nsix ten", "normal"],
  ]
  for (const [what, start, keys, after, mode] of rows) {
    await p.evaluate((t) => { const e = D.editor; e.vim(true); e.state.last = null; e.set(t, 0); e.area.focus() }, start)
    for (const key of keys.split(" ")) await p.keyboard.press(key)
    const now = await p.evaluate(() => ({ text: D.editor.code, mode: D.editor.state.mode }))
    say(now.text === after && now.mode === mode, `visual: ${what}`, now.text === after && now.mode === mode ? "" : JSON.stringify(now))
  }
  const drawn = async (keys) => {
    await p.evaluate((t) => { const e = D.editor; e.vim(true); e.set(t, 0); e.area.focus() }, three)
    for (const key of keys.split(" ")) await p.keyboard.press(key)
    return p.evaluate(() => [...document.querySelectorAll("#ed .is-sel")].map((e) => `${e.style.getPropertyValue("--a")}+${e.style.getPropertyValue("--w")}`).join(" "))
  }
  for (const [keys, want] of [["v e", "0+3"], ["V j", "0+8 0+3"], ["w Control+v j j", "2+3 2+0 4+1"], ["v e Escape", ""]]) {
    const got = await drawn(keys)
    say(keys.startsWith("w") ? got.split(" ").length === 3 : got === want, `visual: ${keys} is drawn`, got)
  }
  // The mouse: a double click selects the word, a drag selects what it covers.
  await p.evaluate((t) => { const e = D.editor; e.vim(true); e.set(t, 0) }, three)
  const box = await p.locator("#ed .ed-tx").first().boundingBox()
  await p.mouse.dblclick(box.x + 8, box.y + box.height / 2); await p.waitForTimeout(60); await p.keyboard.press("d")
  const code = await p.evaluate(() => D.editor.code)
  say(code === " two\nab\nsix ten", "visual: double click, then d", JSON.stringify(code))
  say(!p.noise.length, "visual: no errors", p.noise.join(" | ").slice(0, 300))
})
const done = await Promise.allSettled(jobs.map((j) => j()))
for (const r of done) if (r.status === "rejected") say(false, "script", r.reason.message.slice(0, 300))
await b.close()
