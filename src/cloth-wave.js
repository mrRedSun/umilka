  /** A field changes colour stitch by stitch, starting where the hand was. */
  const wave = (cv, color, [fx, fy], ms = 460) => {
    const s = 24
    return play(cv, (t) => {
      const view = fit(cv)
      if (!view) return false
      const { g, w, h } = view, c = tone(color), far = Math.hypot(Math.max(fx, 1 - fx) * w, Math.max(fy, 1 - fy) * h)
      if (t >= ms) { g.fillStyle = c; g.fillRect(0, 0, w, h); return false }
      for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) {
        const at = (Math.hypot(x - fx * w, y - fy * h) / far) * (ms - 150) + ((x * 13 + y * 7) % 40)
        const k = (t - at) / 110
        if (k <= 0) continue
        if (k >= 1) { g.fillStyle = c; g.fillRect(x, y, s + 0.5, s + 0.5) } else cross(g, x, y, s, c, k)
      }
      return true
    })
  }
  const wipe = (cv) => { runs.get(cv)?.done(); cancelAnimationFrame(runs.get(cv)?.id); runs.delete(cv); fit(cv) }
