  /** One cross stitch: the under leg, then the upper one. `t` is how far the needle has got. */
  const cross = (g, x, y, s, color, t = 1) => {
    if (t <= 0) return
    t = Math.min(1, t)
    const a = s * 0.2, b = s * 0.8
    g.strokeStyle = color
    g.lineCap = "round"
    g.lineWidth = Math.max(1, s * 0.27)
    const leg = (x0, y0, x1, y1, k, alpha) => { g.globalAlpha = alpha; g.beginPath(); g.moveTo(x + x0, y + y0); g.lineTo(x + x0 + (x1 - x0) * k, y + y0 + (y1 - y0) * k); g.stroke() }
    leg(a, a, b, b, Math.min(1, t * 2), 0.62)
    if (t > 0.5) leg(a, b, b, a, t * 2 - 1, 1)
    g.globalAlpha = 1
  }
  const chart = (g, x, y, s, color) => { const r = Math.max(1.5, s * 0.2); g.fillStyle = color; g.fillRect(x + s / 2 - r / 2, y + s / 2 - r / 2, r, r) }
  const back = (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2
  const fit = (cv) => {
    const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio)
    if (!w || !h) return null
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
    const g = cv.getContext("2d")
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    return { g, w, h }
  }
  /** Runs draw(t in ms) until it says it is finished. A new run on the same canvas replaces the old one. */
  const runs = new WeakMap()
  const play = (cv, draw) => new Promise((done) => {
    cancelAnimationFrame(runs.get(cv)?.id)
    runs.get(cv)?.done()
    const run = { id: 0, done }
    runs.set(cv, run)
    const from = performance.now()
    const tick = (now) => { if (runs.get(cv) !== run) return; if (!cv.isConnected || draw(now - from) === false) return done(); run.id = requestAnimationFrame(tick) }
    if (U.calm()) { draw(1e6); return done() }
    run.id = requestAnimationFrame(tick)
  })
