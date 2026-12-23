// node tools/film.mjs a: records the core moment, a step change and the lesson finish as a.webm.
// Frames come from Chromium's own screencast with their real timestamps, so timing is true.
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE)
const id = process.argv[2]
const theme = process.argv[3] ?? "light"
const root = new URL("..", import.meta.url).pathname
const dir = `${root}tmp/film-${id}/`
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const b = await chromium.launch({ timeout: 20000 })
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, colorScheme: theme })
p.setDefaultTimeout(5000)
p.on("pageerror", (e) => console.log("pageerror:", e.message))
await p.goto(`file://${root}${id}/index.html#exercise?bare=1&q=3`)
await p.waitForTimeout(700)
await p.focus("#ed textarea")
const cdp = await p.context().newCDPSession(p)
const frames = []
cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => { frames.push([metadata.timestamp, data]); cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {}) })
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 })
const wait = (ms) => p.waitForTimeout(ms)
const start = Date.now()
await wait(500)
await p.keyboard.press("Control+Shift+Enter"); await wait(1900)
await p.keyboard.press("c"); await wait(140); await p.keyboard.press("w"); await wait(120)
await p.keyboard.type("fib(n - 2)", { delay: 48 }); await wait(120); await p.keyboard.press("Escape"); await wait(200)
await p.keyboard.press("Control+Shift+Enter"); await wait(1750)
await p.keyboard.press("Control+Shift+Enter"); await wait(850)
await p.click(".opt >> nth=0"); await wait(260); await p.click(".js-q"); await wait(900); await p.click(id === "c2" ? "#f6 .js-next" : ".js-q"); await wait(2500)
const end = Date.now()
await cdp.send("Page.stopScreencast")
await b.close()
const list = []
frames.forEach(([t, data], i) => {
  const name = `${String(i).padStart(4, "0")}.jpg`
  writeFileSync(dir + name, Buffer.from(data, "base64"))
  const next = frames[i + 1]?.[0] ?? t + 0.5
  list.push(`file '${name}'\nduration ${Math.max(0.001, next - t).toFixed(4)}`)
})
writeFileSync(`${dir}list.txt`, `${list.join("\n")}\nfile '${String(frames.length - 1).padStart(4, "0")}.jpg'\n`)
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", `${dir}list.txt`, "-vf", "fps=50,format=yuv420p", "-c:v", "libvpx-vp9", "-crf", "24", "-b:v", "0", "-deadline", "good", "-cpu-used", "5", "-row-mt", "1", "-tile-columns", "2", "-threads", "8", "-an", `${root}${id}.webm`], { timeout: 80000 })
console.log(`${id}.webm`, `${frames.length} frames in ${(end - start) / 1000} s`)
