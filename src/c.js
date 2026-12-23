const D = (() => {
  const { $, $$, anim } = U
  let editor, hello, picked = -1, graded = null, shown = 0

  // --- Stitches -----------------------------------------------------------------------------------------
  const tone = (name) => getComputedStyle(U.root).getPropertyValue(name).trim()
  const STEP = 2 // stitched columns per step
  const reps = [["green", "red", "gold"], ["sky", "ink", "gold"], ["red", "gold", "ink"], ["ink", "green", "red"], ["gold", "sky", "ink"], ["green", "ink", "gold"], ["red", "sky", "ink"], ["ink", "red", "gold"]]
  /** The motif of a module: which of its three threads crosses this square, or 0 for bare cloth. */
  const motif = (m, x, y, R) => {
    const c = (R - 1) / 2, P = R + 1, dy = Math.abs(y - c), dx = Math.abs((((x % P) + P) % P) - P / 2), d = dx + dy
    switch (m) {
      case 0: return d <= 1 ? 3 : d > P / 2 + 1 && dy === c && dx === P / 2 ? 2 : d === P / 2 || d === P / 2 - 4 ? 1 : d === P / 2 - 2 || d === P / 2 + 3 ? 2 : 0
      case 1: return (x + dy) % 6 < 2 ? 1 : (x + dy) % 6 === 3 ? 3 : (x + dy) % 6 === 4 && dy === c ? 2 : 0
      case 2: return dx === 0 && dy === 0 ? 3 : (dx === dy && dx <= c) || ((dx === 0 || dy === 0) && d <= c) ? 1 : d === c + 1 ? 2 : 0
      case 3: return ((x >> 1) + y) % 4 === 0 ? 1 : ((x >> 1) + y) % 4 === 2 ? 2 : (x + y) % 8 === 7 ? 3 : 0
      case 4: { const r = Math.max(dx, dy); return r === c ? 1 : r === c - 2 ? 2 : r === 0 ? 3 : 0 }
      case 5: { const a = (x + y) % 6, b = (((x - y) % 6) + 6) % 6; return a === 0 ? 1 : b === 0 ? 2 : a === 3 && b === 3 ? 3 : 0 }
      case 6: { const h = R - 1 - y, e = P / 2 - dx; return h === e || y === R - 1 ? 1 : h < e - 2 && (h + dx) % 2 === 0 ? 2 : h > e + 2 && (y + dx) % 3 === 0 ? 3 : 0 }
      default: return dx === 0 ? 1 : (y - dx) % 3 === 0 && dx <= (R - y) / 1.4 ? 2 : y === R - 1 ? 3 : 0
    }
  }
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

  const cloths = [] // canvases that must be drawn again after a resize or a theme change
  const spanOf = (m) => { let at = 0; return m.lessons.map((l) => { const s = { l, from: at, to: at + l.steps.length * STEP }; at = s.to; return s }) }
  const stitched = (l) => (l.n < 3 ? l.steps.length : l.n === 3 ? U.done() - 11 : 0) * STEP
  /** A module as a band of cloth. Finished steps are stitched; the rest is still the printed chart. */
  const band = (cv, mi, R, { needle = false, threads = 0, fold = 0 } = {}) => {
    const m = U.modules[mi], spans = spanOf(m), total = spans.at(-1).to
    let lit = -1
    const draw = (ms = 1e6) => {
      const view = fit(cv)
      if (!view) return false
      const { g, w } = view
      const cols = fold && w < fold ? total / 2 : total
      const s = w / cols, pale = tone("--chart"), colors = reps[mi].map((n) => tone(`--th-${n}`))
      const rows = fold && w < fold ? 11 : R
      if (!threads && !needle) g.translate(0, (view.h - rows * s) / 2)
      let busy = false
      spans.forEach((sp, i) => {
        const full = sp.from + stitched(sp.l)
        if (lit === i) { g.fillStyle = tone("--cloth-2"); g.fillRect(sp.from * s, 0, (sp.to - sp.from) * s, rows * s) }
        for (let x = sp.from; x < Math.min(sp.to, cols); x += 1) for (let y = 0; y < rows; y += 1) {
          const k = motif(mi, x, y, rows)
          if (!k) continue
          if (x >= full) { if (lit === i) cross(g, x * s, y * s, s, pale); else chart(g, x * s, y * s, s, pale); continue }
          const t = (ms - x * 11 - ((x * 7 + y * 3) % 5) * 22) / 150
          if (t < 1) busy = true
          cross(g, x * s, y * s, s, colors[k - 1], Math.max(0, Math.min(1, t)))
        }
        if (threads && view.h > rows * s + 12) {
          g.strokeStyle = lit === i ? tone("--th-red") : pale
          g.lineWidth = lit === i ? 3 : 2
          const a = ((sp.from + sp.to) / 2) * s, b = ((i + 0.5) / spans.length) * w, y0 = rows * s + 5, y1 = view.h - 1
          g.beginPath(); g.moveTo(a, y0); g.bezierCurveTo(a, y0 + threads * 0.6, b, y1 - threads * 0.6, b, y1); g.stroke()
          g.beginPath(); g.moveTo(sp.from * s + 5, y0); g.lineTo(sp.to * s - 5, y0); g.stroke()
        }
      })
      if (needle) {
        const x = Math.min(cols - 1, spans[2].from + stitched(spans[2].l)) * s + s, c = tone("--th-red")
        const drop = Math.min(1, ms / 420), end = view.h
        g.strokeStyle = c; g.lineWidth = 3; g.lineCap = "round"
        g.beginPath(); g.moveTo(x, 4); g.lineTo(x, 4 + (end - 4) * drop); g.stroke()
        g.fillStyle = c; g.save(); g.translate(x, s * 0.5 + 4); g.rotate(Math.PI / 4); g.fillRect(-7, -7, 14, 14); g.restore()
        if (drop < 1) busy = true
      }
      return busy
    }
    const api = { cv, draw, enter: () => play(cv, draw), lit: (i) => { if (i !== lit) { lit = i; draw() } } }
    cloths.push(api)
    return api
  }

  /** The strip under the step names: one patch for each step of the lesson. */
  const ribbon = (cv, state) => {
    const api = {
      cv, fresh: -1,
      draw(ms = 1e6) {
        const view = fit(cv)
        if (!view) return false
        const { g, w, h } = view, R = 3, s = h / (R + 0.4), pale = tone("--chart"), colors = [tone("--th-green"), tone("--th-gold"), tone("--th-red")]
        const n = Math.floor(w / s)
        let busy = false
        for (let x = 0; x < n; x += 1) {
          const step = Math.min(5, Math.floor((x * 6) / n)), left = Math.ceil((step * n) / 6), kind = state(step)
          if (x === left && step) continue
          for (let y = 0; y < R; y += 1) {
            if (kind === "todo") { if ((x + y) % 2 === 0) chart(g, x * s, y * s, s, pale); continue }
            const k = (x + Math.abs(y - 1)) % 4
            const c = kind === "now" ? colors[1] : k === 0 ? colors[2] : colors[0]
            const t = step === api.fresh ? (ms - (x - left) * 13) / 90 : 2
            if (t < 1) busy = true
            cross(g, x * s, y * s, s, c, Math.max(0, Math.min(1, t)))
          }
        }
        return busy
      },
      fill(step) { api.fresh = step; play(cv, (ms) => api.draw(ms)) },
    }
    cloths.push(api)
    return api
  }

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

  /** The four check strips, drawn on one cloth so that loose stitches can fall the whole way down. */
  const loom = {
    rows: [], loose: [], raf: 0,
    reset() { this.rows = U.checks.map(() => ({ n: 0, state: "" })); this.loose = []; this.draw() },
    draw(now = performance.now()) {
      const cv = $("#loom")
      const view = fit(cv)
      if (!view) return false
      const { g, h } = view, at = cv.getBoundingClientRect()
      const solved = $("#f5 .panel").classList.contains("is-pass")
      const pass = tone(solved ? "--on-field" : "--pass"), miss = tone("--miss"), pale = tone("--soft-field")
      let busy = false
      $$(".ex .strip").forEach((el, i) => {
        const r = el.getBoundingClientRect(), row = this.rows[i], s = 12, cols = Math.floor(r.width / s), x0 = r.right - at.left - cols * s, y0 = r.top - at.top
        if (!r.width) return
        row.cols = cols
        for (let x = 0; x < cols; x += 1) for (let y = 0; y < 3; y += 1) {
          if ((x + Math.abs(y - 1)) % 4 === 2) { continue }
          const t = row.state === "" ? 0 : (now - row.at) / 1 - x * (150 / cols) - y * 12
          const held = row.state === "fail" ? x < 2 : true
          if (row.state === "" || t <= 0 || !held) { g.globalAlpha = 0.5; chart(g, x0 + x * s, y0 + y * s, s, pale); g.globalAlpha = 1; if (row.state && held) busy = true; continue }
          if (t < 70) busy = true
          cross(g, x0 + x * s, y0 + y * s, s, row.state === "fail" ? miss : pass, Math.min(1, t / 70))
        }
        if (row.state === "fail") {
          // The end of the thread, still hanging from the last stitch that held.
          const x = x0 + 2 * s, y = y0 + 1.5 * s, k = Math.min(1, (now - row.at) / 260), sway = Math.sin((now - row.at) / 90) * 7 * Math.max(0, 1 - (now - row.at) / 900)
          g.strokeStyle = miss; g.lineWidth = 2.6; g.lineCap = "round"
          g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 16 * k, y - 9 * k, x + 26 * k, y + 17 * k + sway, x + 46 * k, y + 5 * k + sway); g.stroke()
          if (now - row.at < 900) busy = true
        }
      })
      this.loose = this.loose.filter((p) => { const t = (now - p.born) / 1000; if (t < 0) { busy = true; return true } const y = p.y + p.vy * t + 1500 * t * t; if (y > h + 20) return false; g.save(); g.translate(p.x + p.vx * t, y); g.rotate(p.spin * t); cross(g, -6, -6, 12, miss); g.restore(); busy = true; return true })
      return busy
    },
    go() { play($("#loom"), () => this.draw()) },
    set(i, state) {
      const now = performance.now()
      this.rows[i] = { ...this.rows[i], state, at: now }
      if (state === "fail" && !U.calm()) {
        const r = $$(".ex .strip")[i].getBoundingClientRect(), at = $("#loom").getBoundingClientRect(), s = 12, cols = Math.floor(r.width / s), x0 = r.right - at.left - cols * s
        for (let x = 2; x < Math.min(cols, 2 + Math.ceil(cols * 0.4)); x += 1) for (let y = 0; y < 3; y += 1) if ((x + Math.abs(y - 1)) % 4 !== 2) this.loose.push({ x: x0 + x * s + 6, y: r.top - at.top + y * s + 6, vx: ((x * 37 + y * 11) % 60) - 22, vy: -60 - ((x * 17) % 70), spin: ((x * 7 + y * 3) % 9) - 4, born: now + x * 9 })
      }
      if (U.calm()) { this.rows[i].at = now - 1e5; this.draw() } else this.go()
    },
  }

  /** A few stitches let go of a wrong answer. */
  const fall = (cv, x, y) => {
    if (U.calm()) return
    const bits = Array.from({ length: 16 }, (_, i) => ({ x: x + i * 11, y: y + ((i * 7) % 3) * 12, vx: ((i * 37) % 80) - 40, vy: -120 - ((i * 53) % 110), spin: ((i * 5) % 11) - 5 }))
    play(cv, (ms) => {
      const view = fit(cv)
      if (!view) return false
      const t = ms / 1000, c = tone("--miss")
      let any = false
      for (const b of bits) { const py = b.y + b.vy * t + 1300 * t * t; if (py > view.h + 20) continue; any = true; view.g.save(); view.g.translate(b.x + b.vx * t, py); view.g.rotate(b.spin * t); cross(view.g, -7, -7, 14, c); view.g.restore() }
      return any
    })
  }

  // --- Pages ----------------------------------------------------------------------------------------------
  const kbd = (k) => `<kbd>${k}</kbd>`
  const top = (inner) => `<header class="top"><button class="home" data-go="home" aria-label="umilka, home">${U.logo()}</button>${inner}${U.searchBtn()}${U.profile()}</header>`
  const links = (now) => `<nav class="links">${[["home", "Home"], ["course", "Course"]].map(([v, t]) => `<button data-go="${v}" ${v === now ? `aria-current="page"` : ""}>${t}</button>`).join("")}</nav>`
  const steps = (list, now, go) => top(`<nav class="steps" aria-label="Steps in this lesson"><canvas aria-hidden="true"></canvas>${list.map((s, i) => `<button ${go(i)} ${i === now ? `aria-current="step"` : ""} data-tip="${s.title}|${s.kind}" aria-label="Step ${i + 1}, ${s.title}"><span class="num">${i + 1}</span><span class="nm">${s.title}</span></button>`).join("")}</nav>`)
  const lessonSteps = (now) => steps(U.steps, now, (i) => (i === 4 ? `data-go="exercise"` : i === 5 ? `data-go="quiz"` : `data-act="other"`))
  const credit = `<div class="cred"><p class="cred-line"><span>Rust fundamentals is an independent adaptation of <a href="https://github.com/google/comprehensive-rust" target="_blank" rel="noopener noreferrer">Comprehensive Rust</a> by Google LLC and contributors. Text CC BY 4.0, code Apache 2.0.</span></p></div>`
  const lessonAct = (l) => (l.n === 3 ? `data-go="exercise"` : l.n === 2 ? `data-go="explainer"` : `data-act="lesson"`)

  const home = () => `<div class="page">${top(links("home"))}<main>
      <section class="hero"><canvas id="hero" aria-hidden="true"></canvas><div class="spans">${spanOf(U.modules[0]).map((s) => `<button data-v="g:${s.l.steps.length}" ${lessonAct(s.l)} data-tip="${s.l.n}. ${s.l.title}" aria-label="Lesson ${s.l.n}, ${s.l.title}"></button>`).join("")}</div></section>
      <div class="home-g"><section class="now-box"><h1 data-sk>Fibonacci</h1><div class="now-row"><p data-sk>Step 5 of 6 in <b>Arithmetic, inference and Fibonacci</b>. The base case is written. The recursive one is not right yet.</p><button class="btn btn-main" data-go="exercise">Continue ${U.icon("right")}</button></div></section>
        <section class="mini"><header><h2>Rust fundamentals</h2><span class="quiet"><span class="num js-done">15</span> of ${U.totalSteps} steps</span></header><ul>${U.modules.map((m) => `<li><button data-go="course" data-tip="${m.lessons.length} lessons"><span class="nm">${m.title}</span><canvas aria-hidden="true" data-sk></canvas></button></li>`).join("")}</ul></section>
        <section class="after"><header><h2>After this</h2></header><ul><li><button data-go="quiz"><span class="num">6</span><span>When does fib panic?<small>Quiz, ends the lesson</small></span></button></li>${U.lessons.slice(3, 7).map((l) => `<li><button data-act="lesson"><span class="num">${l.n}</span><span>${l.title}<small>Lesson, ${l.minutes} minutes</small></span></button></li>`).join("")}</ul></section></div>
    </main>${credit}</div>`

  const course = () => `<div class="page">${top(links("course"))}<main><section class="crs"><h1>Rust<br>fundamentals</h1><div class="crs-side"><p>Learn Rust from the ground up. Every example runs in your browser, and almost every step asks you to write or fix code.</p><div class="sum"><span class="num js-done">15</span><span>of ${U.totalSteps} steps<br>in 45 lessons</span></div><button class="btn btn-main" data-go="exercise">Continue with Fibonacci ${U.icon("right")}</button></div></section>
      ${U.modules.map((m, i) => `<section class="band" data-i="${i}" data-v="cols:${spanOf(m).at(-1).to};n:${m.lessons.length}"><header><h2>${m.title}</h2><span class="quiet">${i ? `${m.lessons.length} lessons` : "2 of 6 lessons done"}</span></header><canvas aria-hidden="true"></canvas><ol class="les-row">${m.lessons.map((l) => `<li><button class="les${l.n < 3 ? " is-done" : l.n === 3 ? " is-now" : ""}" ${lessonAct(l)}><span class="num">${l.n}</span><span data-sk>${l.title}</span><small>${l.n < 3 ? "Done" : l.n === 3 ? "4 of 6 steps" : `${l.minutes} min`}</small></button></li>`).join("")}</ol></section>`).join("")}
    </main>${credit}</div>`

  const exercise = () => `<div class="frame" id="f5">${lessonSteps(4)}<main class="ex" data-pane="task">
      <section class="stage"><div class="ed-pane"><div class="bar"><b>main.rs</b><span>Saved</span></div><div id="ed" data-sk></div><div class="ed-status"><b class="mode js-mode"></b><span class="grow js-vmsg"></span><span class="js-pos"></span></div></div>
        ${U.divider("split-low", "y", "Resize the output")}${U.divider("split-wide", "x", "Resize the output")}
        <div class="out-pane"><div class="bar"><b>Output</b><span class="js-how"></span><span class="grow"></span><button class="btn js-run" data-act="run">Run ${kbd("Ctrl ↵")}</button></div><div class="out" id="out"></div></div></section>
      ${U.divider("split-side", "x", "Resize the instructions")}
      <section class="panel"><canvas id="wave" aria-hidden="true"></canvas><canvas id="loom" aria-hidden="true"></canvas><div class="panel-in"><div class="about"><h1 data-sk>Fibonacci</h1><div data-sk>${U.brief}<p class="note">${U.note}</p></div>${U.hints.map((h, i) => `<div class="hint" data-n="${i + 1}" aria-hidden="true"><div><p>${h}</p></div></div>`).join("")}</div>
          <div class="hint-row"><button class="txt js-hint" data-act="hint">${U.icon("bulb")}Hint 1 of 2</button><button class="txt" data-act="solution">${U.icon("eye")}Solution</button></div>
          <ol class="tests">${U.checks.map((c, i) => `<li class="chk" data-i="${i}"><span class="lab">${c}</span><span class="strip"></span><div class="why"></div></li>`).join("")}</ol></div>
        <div class="go"><p class="say" role="status"></p><button class="btn btn-main js-check" data-act="check">Check ${kbd("Ctrl ⇧ ↵")}</button></div></section>
      <div role="tablist" class="phone-tabs" aria-label="Parts of the exercise"><span class="thumb"></span><button role="tab" aria-selected="true" data-act="pane" data-pane="task">Task</button><button role="tab" aria-selected="false" data-act="pane" data-pane="code">Code</button><button role="tab" aria-selected="false" data-act="pane" data-pane="checks">Checks<span class="js-badge"></span></button></div>
    </main>${U.credits(3)}</div>`

  const explainer = () => `<div class="frame" id="f1">${steps(U.helloSteps, 0, (i) => (i ? `data-act="other2"` : ""))}<main class="xp"><section class="xp-stage"><div id="ed0" data-sk></div><div class="xp-run"><div class="out" id="out0"></div><button class="btn" data-act="run0">Run ${kbd("Ctrl ↵")}</button><button class="btn btn-main" data-act="other2">Next: Print two lines ${U.icon("right")}</button></div>
        <div class="xp-more"><section><h2>More to explore</h2><div data-sk>${U.more}</div></section><section><h2>In this lesson</h2><ol class="xp-steps">${U.helloSteps.map((s, i) => `<li><button ${i ? `data-act="other2"` : `aria-current="step"`}><span class="num">${i + 1}</span><span>${s.title}</span><span class="quiet">${s.kind}</span></button></li>`).join("")}</ol></section></div></section>
      <section class="panel is-pass"><div class="panel-in"><h1 data-sk>Hello, World</h1><p class="xp-lead" data-sk>Let us jump into the simplest possible Rust program, a classic Hello World program.</p><ul class="facts">${U.facts.map(([f, t]) => `<li><button data-find='${f}' data-sk><code class="tok">${U.esc(f)}</code><span>${t}</span></button></li>`).join("")}</ul></div></section><svg id="yarn" aria-hidden="true"><path/></svg>
    </main>${U.credits(2)}</div>`

  const quiz = () => `<div class="frame" id="f6">${lessonSteps(5)}<main class="qz" id="qz"></main>${U.credits(3)}</div>`
  const drawQuiz = (way) => {
    const q = U.quiz[U.state.q]
    picked = -1
    graded = null
    $("#qz").innerHTML = `<div class="qz-top"><section class="qz-ask"><p class="where">When does fib panic?<span class="pips" role="img" aria-label="Question ${U.state.q + 1} of 3">${U.quiz.map((_, i) => `<i class="${i < U.state.q ? "ok" : i === U.state.q ? "on" : ""}"></i>`).join("")}</span></p><h1 class="ask" id="ask">${q.prompt}</h1></section><section class="qz-code">${q.code ? `<p class="quiet">${q.label ?? "main.rs"}</p><pre>${U.block(q.code)}</pre>` : ""}</section></div>
      <div class="opts" role="radiogroup" aria-labelledby="ask">${q.options.map((o, i) => `<button class="opt${o.replace(/<[^>]+>/g, "").length < 5 ? " is-short" : ""}" role="radio" aria-checked="false" data-act="pick" data-i="${i}"><canvas aria-hidden="true"></canvas><span class="key">${"ABCD"[i]}</span><span class="val">${o}</span><span class="say"></span></button>`).join("")}</div>
      <div class="qz-go"><span class="say" role="status">Question ${U.state.q + 1} of 3</span><button class="btn btn-main js-q" data-act="answer" disabled>Check ${kbd("↵")}</button></div>`
    if (way) { anim($(".qz-top"), [{ transform: "translateX(60px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }); $$(".opt").forEach((o, i) => anim(o, [{ transform: "translateX(110px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 300, delay: 40 + i * 40, easing: "cubic-bezier(.2,.8,.2,1)" })) }
  }

  const count = () => { const n = U.done(); for (const el of $$(".js-done")) U.count(el, n, shown, 480); shown = n }
  const button = (el, html, act) => { if (el.dataset.html === html) return; el.dataset.html = html; el.dataset.act = act; el.innerHTML = html }
  const out = (kind, text, box = $("#out")) => {
    if (box.id === "out") $(".js-how").textContent = { busy: "Compiling", ok: "Finished", panic: "Panicked", error: "Does not compile", none: "" }[kind]
    box.innerHTML = kind === "none" ? `<p class="empty">Nothing printed yet. Run shows what <code>main</code> prints.</p>` : kind === "busy" ? `<span class="busy"></span>` : `<pre>${text}</pre>`
    if (kind !== "none" && kind !== "busy") anim(box.firstChild, [{ transform: "translateY(12px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 200, easing: "cubic-bezier(.2,.8,.2,1)" })
  }
  const compiler = (message, line) => `<b class="t-bad">error</b>: ${U.esc(message)}\n  <span class="quiet">--&gt; main.rs:${line}</span>`
  const say = (text) => { $(".go .say").textContent = text }
  const tidy = () => {
    for (const r of $$(".chk")) { delete r.dataset.is; $(".why", r).innerHTML = "" }
    $("#f5 .panel").classList.remove("is-pass")
    wipe($("#wave"))
    loom.reset()
    $(".js-badge").textContent = ""
    say("")
    $("#f5 .is-ready")?.classList.remove("is-ready")
    button($(".js-check"), `Check ${kbd("Ctrl ⇧ ↵")}`, "check")
    $(".js-check").classList.remove("is-down")
  }
  const redraw = () => { for (const c of cloths) if (c.cv.isConnected) c.draw(); if (U.state.view === "exercise") loom.draw(); const w = $("#wave"); if ($("#f5 .panel").classList.contains("is-pass")) wipe(w) }

  /** The bigger moment: the mark is stitched, the run triangle arrives on its thread, and the lesson's band is sewn along the hem. */
  const sew = (cv) => {
    const u = new Path2D("M2 2h3.8v7.5a3 3 0 0 0 4.67 2.49L14.98 8.96A6.5 6.5 0 1 1 2 9.5z"), run = new Path2D("M11 2l6.4 4.3-6.4 4.3z")
    const probe = document.createElement("canvas").getContext("2d")
    const N = 54 // squares across the mark; fine enough to keep its gap open
    const pick = (path) => { const list = []; for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x += 1) if (probe.isPointInPath(path, ((x + 0.5) * 18) / N, ((y + 0.5) * 18) / N)) list.push([x, y]); return list }
    const bowl = pick(u), tri = pick(run)
    const draw = (ms) => {
      const view = fit(cv)
      if (!view) return false
      const { g, w, h } = view, small = w <= 720
      const size = small ? 230 : Math.min(w * 0.4, h * 0.74), s = size / N, x0 = small ? (w - size) / 2 : w * 0.245 - size / 2, y0 = small ? 22 : (h * 0.86 - size) / 2
      const ink = tone("--on-field"), green = tone("--pass"), hem = reps[0].map((n) => tone(`--th-${n === "gold" ? "ink" : n}`))
      for (const [x, y] of bowl) cross(g, x0 + x * s, y0 + y * s, s, ink, (ms - (x + (N - y)) * 3.2) / 90)
      const k = Math.max(0, Math.min(1, (ms - 330) / 420)), off = (1 - back(k)) * -(x0 + size * 0.7)
      if (k > 0) {
        if (k < 1) { g.strokeStyle = green; g.lineWidth = 3; g.setLineDash([12, 8]); g.beginPath(); g.moveTo(0, y0 + (6.3 / 18) * size); g.lineTo(x0 + (11 / 18) * size + off, y0 + (6.3 / 18) * size); g.stroke(); g.setLineDash([]) }
        for (const [x, y] of tri) cross(g, x0 + x * s + off, y0 + y * s, s, green)
      }
      const c = w / Math.round(w / (small ? 13 : 20)), rows = 5
      for (let x = 0; x * c < w - 1; x += 1) for (let y = 0; y < rows; y += 1) { const m = motif(0, x, y + 1, 7); if (m) cross(g, x * c, h - (rows - y) * c - 10, c, hem[m - 1], (ms - 560 - (x * c * 460) / w) / 110) }
      return ms < 1180
    }
    cloths.push({ cv, draw: () => draw(1e6) })
    play(cv, draw)
  }
  const finish = () => {
    U.state.finished = true
    count()
    const el = document.createElement("div")
    el.id = "fin"
    el.innerHTML = `<canvas aria-hidden="true"></canvas><div class="txtside"><h1 tabindex="-1">Lesson 3 is done</h1><ul>${U.objectives.map((o) => `<li>${o}</li>`).join("")}</ul><div class="go2"><button class="btn btn-main" data-act="leave">Next: Blocks, if and match ${U.icon("right")}</button><b>22 minutes</b></div></div>`
    document.body.append(el)
    $(".btn", el).focus({ preventScroll: true })
    U.say("Lesson 3 finished")
    anim(el, [{ clipPath: "inset(0 0 0 100%)" }, { clipPath: "inset(0)" }], { duration: 320, easing: "cubic-bezier(.7,0,.15,1)" })
    sew($("canvas", el))
    ;[$("h1", el), ...$$("li", el), $(".go2", el)].forEach((x, i) => anim(x, [{ transform: "translateX(90px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 380, delay: 240 + i * 50, easing: "cubic-bezier(.2,.8,.2,1)" }))
  }

  let hero, bands = [], minis = [], rib1, rib5, rib6
  const api = {
    get editor() { return editor },
    mount() {
      $("#app").innerHTML = `<div data-view="home">${home()}</div><div data-view="course">${course()}</div><div data-view="explainer">${explainer()}</div><div data-view="exercise">${exercise()}</div><div data-view="quiz">${quiz()}</div>${U.dialogs()}`
      for (const b of $$(".spans button")) b.style.flexGrow = getComputedStyle(b).getPropertyValue("--g") || 5
      editor = U.makeEditor($("#ed"), {
        at: U.attemptAt,
        onMode: (s) => {
          $(".js-mode").textContent = !s.vim ? "" : s.mode === "command" ? `:${s.cmd}` : `-- ${s.mode.toUpperCase()} --`
          $(".js-vmsg").textContent = s.message || s.pending || ""
          $(".js-pos").textContent = `${s.line}:${s.col}`
        },
        onEdit: () => api.edited(),
      })
      hello = U.makeEditor($("#ed0"), { code: U.hello, first: 1, fold: false, at: 26, onEdit: () => out("none", "", $("#out0")) })
      U.lens($(".facts"), $("#ed0"))
      out("none", "")
      out("ok", "Hello 🌍!", $("#out0"))
      const wide = (b, o) => U.split($(b), o)
      wide(".split-side", { box: $(".ex"), from: "end", name: "--w1", min: () => 340, max: (n) => n * 0.62, base: () => $("#f5 .panel").offsetWidth })
      wide(".split-low", { box: $(".stage"), axis: "y", from: "end", name: "--h-out", min: () => 64, max: (n) => n * 0.7, base: () => $(".out-pane").offsetHeight })
      wide(".split-wide", { box: $(".stage"), from: "end", name: "--w2", min: () => 220, max: (n) => n * 0.6, base: () => $(".out-pane").offsetWidth })
      const seen = new ResizeObserver(() => { if (!$("#f5 .panel").classList.contains("is-busy")) loom.draw() })
      for (const q of ["#f5 .panel", "#f5 .about", "#f5 .tests"]) seen.observe($(q))
      $("#f5 .panel-in").addEventListener("scroll", () => loom.draw(), { passive: true })
      loom.reset()
      hero = band($("#hero"), 0, 15, { needle: true, fold: 721 })
      minis = $$(".mini canvas").map((c, i) => band(c, i, 3))
      bands = $$(".band").map((b, i) => band($("canvas", b), i, 7, { threads: 34 }))
      $$(".band").forEach((b, i) => {
        const at = (e) => bands[i].lit(e.target.closest?.(".les") ? $$(".les", b).indexOf(e.target.closest(".les")) : -1)
        b.addEventListener("pointerover", at); b.addEventListener("focusin", at)
        b.addEventListener("pointerleave", () => bands[i].lit(-1)); b.addEventListener("focusout", () => bands[i].lit(-1))
      })
      const lesson = (i) => (i < 4 || (i === 4 && U.state.solved) || (i === 5 && U.state.finished) ? "ok" : i === 4 || i === 5 ? "now" : "todo")
      rib1 = ribbon($("#f1 .steps canvas"), () => "ok")
      rib5 = ribbon($("#f5 .steps canvas"), (i) => (i === 5 && !U.state.finished ? "todo" : lesson(i)))
      rib6 = ribbon($("#f6 .steps canvas"), (i) => (i === 4 && !U.state.solved ? "todo" : lesson(i)))
      drawQuiz()
      addEventListener("resize", () => requestAnimationFrame(redraw))
      // A thread runs from the sentence to the place in the code it talks about.
      const yarn = $("#yarn path")
      const pull = (e) => {
        const b = e.target.closest?.("[data-find]"), box = $("#yarn").getBoundingClientRect()
        if (!b || !box.width) return
        requestAnimationFrame(() => {
          const lens = $("#ed0 .lens.is-on")
          if (!lens) return yarn.removeAttribute("d")
          const l = parseFloat(getComputedStyle(lens).getPropertyValue("--l")), c = parseFloat(getComputedStyle(lens).getPropertyValue("--c")), n = parseFloat(getComputedStyle(lens).getPropertyValue("--w"))
          const body = $("#ed0 .ed-lines").getBoundingClientRect(), tx = $$("#ed0 .ed-tx")[l].getBoundingClientRect(), row = $$("#ed0 .ed-ln")[l].getBoundingClientRect()
          const ch = hello.ch ??= (() => { const s = document.createElement("span"); s.textContent = "0".repeat(20); s.style.cssText = "position:absolute;visibility:hidden"; $("#ed0").append(s); const w = s.getBoundingClientRect().width / 20; s.remove(); return w })()
          const x1 = tx.left + (c + n) * ch - box.left + 4, y1 = row.top + row.height / 2 - box.top
          const t = $(".tok", b).getBoundingClientRect(), x2 = t.left - box.left - 10, y2 = t.top + t.height / 2 - box.top
          void body
          yarn.setAttribute("d", `M${x1} ${y1}C${x2 - 6} ${y1} ${x2 - 70} ${y2} ${x2} ${y2}`)
          const len = yarn.getTotalLength()
          anim(yarn, [{ strokeDasharray: `0 ${len}` }, { strokeDasharray: `${len} 0` }], { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" })
        })
      }
      $(".facts").addEventListener("pointerover", pull)
      $(".facts").addEventListener("focusin", pull)
      for (const t of ["pointerleave", "focusout"]) $(".facts").addEventListener(t, () => yarn.removeAttribute("d"))
      document.addEventListener("keydown", (e) => {
        if (U.state.view !== "quiz" || e.ctrlKey || e.metaKey || e.altKey || $("dialog[open]") || $(".me.is-open") || $("#fin")) return
        const i = "abcd".indexOf(e.key.toLowerCase()), opt = i >= 0 && $$(".opt")[i]
        if (opt) opt.click()
        if (e.key === "Enter" && !e.target.closest(".js-q,.top,.cred")) { e.preventDefault(); $(".js-q").click() }
      })
    },
    themed() { hello.ch = undefined; requestAnimationFrame(redraw); redraw() },
    edited() { U.stop(); if ($(".js-check").dataset.act === "next" || $$(".chk").some((r) => r.dataset.is) || $(".js-check").classList.contains("is-down") || $(".go .say").textContent) tidy() },
    vimmed() {},
    canGoOn: () => $(".js-check").dataset.act === "next",
    enter(view, move) {
      count()
      const start = () => {
        for (const seg of $$(".phone-tabs")) { const on = $("[aria-selected=true]", seg); if (on?.offsetWidth) U.pick(seg, on) }
        if (view === "home") { if (move === "load") hero.enter(); else hero.draw(); minis.forEach((m) => m.draw()) }
        if (view === "course") bands.forEach((b) => b.draw())
        if (view === "explainer") rib1.draw()
        if (view === "exercise") { rib5.draw(); loom.draw() }
        if (view === "quiz") rib6.draw()
      }
      start()
      document.fonts.ready.then(() => requestAnimationFrame(() => { if (move !== "load") start(); else loom.draw() }))
      if (view === "exercise") setTimeout(() => { if (innerWidth > 720 && !$("dialog[open]")) editor.area.focus({ preventScroll: true }) }, 30)
      if (view === "quiz" && graded === null) drawQuiz()
    },
    hint(n) {
      const h = $(`.hint[data-n="${n}"]`)
      h.setAttribute("aria-hidden", "false")
      const b = $(".js-hint")
      if (n >= 2) b.hidden = true
      else b.innerHTML = `${U.icon("bulb")}Hint 2 of 2`
      const until = performance.now() + 300
      const follow = () => { loom.draw(); if (performance.now() < until) requestAnimationFrame(follow) }
      follow()
      setTimeout(() => h.scrollIntoView({ block: "nearest", behavior: U.calm() ? "auto" : "smooth" }), 240)
    },
    async run() {
      U.stop()
      if (U.state.view === "explainer") return api.acts.run0()
      out("busy")
      $(".js-run").classList.add("is-down")
      if (innerWidth <= 720) api.acts.pane($("[role=tab][data-pane=code]"))
      await U.sleep(340)
      $(".js-run").classList.remove("is-down")
      const r = U.grade(editor.code)
      if (r.compile) return api.broken(r.compile)
      out(r.panicked ? "panic" : "ok", U.esc(r.printed))
      U.say(r.printed)
    },
    broken(c) { tidy(); out("error", compiler(c.message, c.line + 21)); editor.diag(c.line, U.esc(c.message)); say("The compiler stopped before the checks."); if (innerWidth <= 720) api.acts.pane($("[role=tab][data-pane=code]")) },
    async check() {
      const btn = $(".js-check")
      tidy()
      editor.diag()
      if (innerWidth <= 720) api.acts.pane($("[role=tab][data-pane=checks]"))
      await U.check(editor.code, {
        gap: 45,
        compiling: () => { btn.classList.add("is-down"); out("busy") },
        each: async (i, r, live) => {
          const row = $$(".chk")[i]
          row.scrollIntoView({ block: "nearest" })
          loom.set(i, r.ok ? "pass" : "fail")
          await U.sleep(r.ok ? 170 : 210)
          if (live()) row.dataset.is = r.ok ? "pass" : "fail"
        },
        broken: (c) => api.broken(c),
        done: async (rep) => {
          btn.classList.remove("is-down")
          out(rep.panicked ? "panic" : "ok", U.esc(rep.printed))
          $(".js-badge").textContent = `${rep.passed}/4`
          if (rep.passed === 4) {
            U.state.solved = true
            count()
            say("All checks passed. Well done.")
            button(btn, `Next step ${kbd("Ctrl ⇧ ↵")}`, "next")
            rib5.fill(4)
            $$("#f5 .steps button")[5].classList.add("is-ready")
            U.say("All checks passed")
            const panel = $("#f5 .panel"), p = panel.getBoundingClientRect(), b = btn.getBoundingClientRect()
            await wave($("#wave"), "--done", [(b.left + b.width / 2 - p.left) / p.width, (b.top + b.height / 2 - p.top) / p.height])
            if (btn.dataset.act !== "next") return
            panel.classList.add("is-pass")
            wipe($("#wave"))
            loom.draw()
            return
          }
          const r = rep.results[rep.first]
          if (!r.hidden) { $(".why", $$(".chk")[rep.first]).innerHTML = `Expected <code>${U.esc(r.expected)}</code>, your code gave <code class="got">${U.esc(r.got)}</code>`; loom.draw() }
          const small = rep.results[2].ok ? r : rep.results[2]
          if (small.label) editor.diag(rep.line, `${small.label} should be ${small.expected}, this gives ${U.esc(small.got)}`)
          editor.lineEl(rep.line)?.scrollIntoView({ block: "nearest" })
          say(rep.passed ? `${rep.passed} of 4 held. Look at the marked line, then check again.` : "Not yet. Look at the marked line, then check again.")
          U.say(`${rep.passed} of 4 checks passed`)
        },
      })
    },
    next() { U.go("quiz", "step") },
    reset() { editor.set(U.attempt, U.attemptAt); tidy(); out("none", ""); for (const h of $$(".hint")) h.setAttribute("aria-hidden", "true"); $(".js-hint").hidden = false; $(".js-hint").innerHTML = `${U.icon("bulb")}Hint 1 of 2`; $("#fin")?.remove(); drawQuiz(); redraw() },
    acts: {
      other2: () => U.toast("Only step 1 of this lesson is built in this prototype."),
      async run0() {
        const box = $("#out0")
        out("busy", "", box)
        await U.sleep(300)
        const r = U.printed(hello.code)
        if (r.error) { hello.diag(r.line, U.esc(r.error)); out("error", compiler(r.error, r.line + 1), box) } else { hello.diag(); out("ok", U.esc(r.text), box) }
      },
      pane(el) { $(".ex").dataset.pane = el.dataset.pane; U.pick(el.parentElement, el); if (el.dataset.pane === "code") editor.paint(); loom.draw() },
      pick(el) {
        if (graded === true) return
        graded = null
        picked = +el.dataset.i
        for (const o of $$(".opt")) { o.setAttribute("aria-checked", o === el); o.classList.remove("is-wrong"); $(".say", o).innerHTML = "" }
        $(".js-q").disabled = false
        $(".qz-go .say").textContent = `Question ${U.state.q + 1} of 3`
      },
      async answer() {
        const q = U.quiz[U.state.q], el = $$(".opt")[picked], right = picked === q.answer
        graded = right
        $(".qz-go .say").textContent = right ? "Right" : "Not that one. Pick another."
        U.say(right ? "Right" : "Not that one")
        const cv = $("canvas", el)
        if (right) {
          button($(".js-q"), `${U.state.q < 2 ? "Next question" : "Finish the lesson"} ${kbd("↵")}`, "onward")
          await wave(cv, "--done", [0.5, 1], 340)
          if (!el.isConnected) return
          el.classList.add("is-right")
          wipe(cv)
          $(".say", el).innerHTML = q.explanation
        } else {
          el.classList.add("is-wrong")
          $(".say", el).innerHTML = q.feedback[picked]
          $(".js-q").disabled = true
          fall(cv, 30, el.clientHeight * 0.45)
        }
      },
      onward() { if (U.state.q < 2) { U.state.q += 1; drawQuiz(true) } else finish() },
      leave() { $("#fin").remove(); U.go("course") },
    },
  }
  return api
})()
U.boot(D)
