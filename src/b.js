const D = (() => {
  const { $, $$, anim } = U
  let editor, hello, picked = -1, graded = null, shown = 0, at = 0

  // --- The cursor. Four corners, each on its own spring: the ones in front arrive first, so a long jump
  // --- leaves a short smear, the way Neovide draws it. It only runs while it moves.
  const cur = {
    pts: null, goal: null, raf: 0, el: null,
    rect(el) { const r = el.getBoundingClientRect(); return r.width ? [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]] : null },
    draw() { $("#cur polygon").setAttribute("points", this.pts ? this.pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ") : "") },
    to(el, { jump = false } = {}) {
      this.el = el
      cancelAnimationFrame(this.raf)
      const goal = el && this.rect(el)
      if (!goal) { this.pts = null; return this.draw() }
      if (jump || U.calm() || !this.pts) { this.pts = goal; return this.draw() }
      const mid = (q) => [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2]
      const [ax, ay] = mid(this.pts), [bx, by] = mid(goal)
      const lead = goal.map(([x, y]) => (x - bx) * (bx - ax) + (y - by) * (by - ay) > 0)
      let last = performance.now()
      const step = (now) => {
        const dt = Math.min(32, now - last)
        last = now
        let moving = false
        this.pts = this.pts.map((p, i) => p.map((v, k) => {
          const next = v + (goal[i][k] - v) * (1 - Math.exp(-dt / (lead[i] ? 16 : 42)))
          if (Math.abs(goal[i][k] - next) > 0.4) moving = true
          return next
        }))
        if (!moving) this.pts = goal
        this.draw()
        if (moving) this.raf = requestAnimationFrame(step)
      }
      this.raf = requestAnimationFrame(step)
    },
    hide() { cancelAnimationFrame(this.raf); this.pts = null; this.el = null; this.draw() },
    /** Flies to the editor's own cursor and hands over to it. */
    home() { const c = $("#ed .ed-cursor"); if (!c?.getBoundingClientRect().width) return this.hide(); this.to(c); const mine = this.raf; setTimeout(() => { if (this.raf === mine || this.el === c) this.hide() }, 260) },
  }

  const tab = (s, i, now, all, go) => `<button class="buf${all || i < now ? " is-done" : ""}" ${go} ${i === now ? `aria-current="step"` : ""} data-tip="${s.title}|${s.kind}"><span class="n">${all || i < now ? "✓" : i}</span><span>${s.title}</span></button>`
  const tabs = (inner) => `<header class="tabs"><button class="home" data-go="home" aria-label="umilka, home">${U.logo()}</button><nav class="bufs">${inner}</nav>${U.searchBtn()}${U.profile()}</header>`
  const lessonTabs = (now) => tabs(U.steps.map((s, i) => tab(s, i + 1, now, false, i === 4 ? `data-go="exercise"` : i === 5 ? `data-go="quiz"` : `data-act="other"`)).join(""))
  const pageTabs = (now) => tabs([["home", "Home"], ["course", "Rust fundamentals"], ["exercise", "Fibonacci"]].map(([v, t], i) => `<button class="buf" data-go="${v}" ${v === now ? `aria-current="page"` : ""}><span class="n">${i + 1}</span><span>${t}</span></button>`).join(""))
  const stat = (mode, msg, right, id = "") => `<div class="stat" ${id}><i class="wash"></i><span class="mode js-mode">${mode}</span><span class="msg">${msg}</span>${right}</div>`
  const credit = `<div class="cred"><p class="cred-line"><span>Rust fundamentals is an independent adaptation of <a href="https://github.com/google/comprehensive-rust" target="_blank" rel="noopener noreferrer">Comprehensive Rust</a> by Google LLC and contributors. Text CC BY 4.0, code Apache 2.0.</span></p></div>`

  // --- Home: a buffer around the current step ---------------------------------------------------------
  const lines = [
    ...U.lessons.slice(0, 2).map((l) => ({ t: l.title, note: `lesson ${l.n}`, done: true, l })),
    ...U.steps.slice(0, 4).map((s) => ({ t: s.title, note: s.kind.toLowerCase(), done: true, s })),
    { t: "Fibonacci", note: "", now: true, go: "exercise" },
    { t: "When does fib panic?", note: "quiz", go: "quiz", s: U.steps[5] },
    ...U.lessons.slice(3).map((l) => ({ t: l.title, note: `lesson ${l.n}`, l })),
  ]
  const kindOf = { E: "Read", X: "Exercise", G: "Long exercise", Q: "Quiz" }
  const lookAt = (l) => `<h2>${l.title}</h2><p class="meta">Lesson ${l.n}, ${U.modules[l.m].title}. ${l.minutes} minutes, ${l.exercises} exercises.</p>${stepList(l)}`
  const stepList = (l) => `<ol class="kinds">${[...l.steps].map((k, i) => `<li><span class="n">${i + 1}</span><span>${l.n === 3 ? U.steps[i].title : l.n === 2 ? U.helloSteps[i].title : kindOf[k]}</span><span class="${l.n < 3 || (l.n === 3 && i < 4) ? "ok" : "quiet"}">${l.n < 3 || (l.n === 3 && i < 4) ? "ok" : l.n === 3 ? U.steps[i].kind : ""}</span></li>`).join("")}</ol>`
  const lookNow = () => `<h2>Your fib, so far</h2><p class="meta">Step 5 of 6 in Arithmetic, inference and Fibonacci. The recursive case is not right yet.</p><pre>${U.block(U.attempt.split("\n").slice(0, 9).join("\n"))}</pre>`
  const cells = (m) => `<span class="cells">${m.lessons.flatMap((l, k) => [...l.steps].map((_, i) => `<i class="${i === 0 && k ? "g " : ""}${l.n < 3 || (l.n === 3 && i < 4) ? "ok" : l.n === 3 && i === 4 ? "on" : ""}"></i>`)).join("")}</span>`
  const map = () => `<section class="map"><h3><span>Rust fundamentals</span><span><span class="js-done">15</span> of ${U.totalSteps} steps</span></h3>${U.modules.map((m) => `<button data-go="course" data-tip="${m.lessons.length} lessons"><span class="nm">${m.title}</span>${cells(m)}</button>`).join("")}</section>`
  const home = () => `<div class="frame">${pageTabs("home")}<main class="home-v"><section class="pane wheel"><ol>${lines.map((x, i) => `<li><button class="row" data-act="line" data-i="${i}"><span class="no"></span><span class="sg">${x.done ? "✓" : ""}</span><span class="tt">${x.t}</span><span class="nt">${x.note}</span></button></li>`).join("")}</ol></section>
      <div class="home-side pane"><section class="pane scroll"><div class="look"><div class="js-look" data-sk>${lookNow()}</div><button class="btn btn-main js-open" data-act="open">Continue <kbd>↵</kbd></button><div class="wide-more"><h3>In this lesson</h3>${stepList(U.lessons[2])}</div></div></section>${map()}</div></main>
    ${stat("HOME", `<span class="js-dist">You are here</span>`, `<span class="right keys"><kbd>j k</kbd> move</span><span class="right keys"><kbd>↵</kbd> open</span><span class="right"><span class="js-done">15</span>/${U.totalSteps}</span>`)}${credit}</div>`

  const drawHome = (n, jump) => {
    at = Math.max(0, Math.min(lines.length - 1, n))
    const rows = $$(".wheel .row")
    rows.forEach((r, i) => {
      const far = Math.abs(i - at)
      r.dataset.far = Math.min(4, far)
      $(".no", r).textContent = far === 0 ? (lines[at].now ? "now" : far) : far
      if (i === at) r.setAttribute("aria-current", "true")
      else r.removeAttribute("aria-current")
    })
    const x = lines[at]
    $(".js-look").innerHTML = x.now ? lookNow() : x.l ? lookAt(x.l) : `<h2>${x.t}</h2><p class="meta">${x.s.kind} in Arithmetic, inference and Fibonacci.</p>${x.done ? `<p class="meta">Done. Open it again whenever you like.</p>` : `<p class="meta">Three questions, and the lesson is finished.</p>`}`
    $(".js-open").innerHTML = `${x.now ? "Continue" : x.done ? "Open again" : "Open"} <kbd>↵</kbd>`
    const nowAt = lines.findIndex((l) => l.now)
    $(".js-dist").textContent = at === nowAt ? "You are here" : at < nowAt ? `${nowAt - at} back` : `${at - nowAt} ahead`
    // Keep the current line a little above the middle. Sizes are read from the rules, not mid-transition.
    const list = $(".wheel ol")
    const size = (i) => ({ 0: 1, 1: 1, 2: 1, 3: 1 }[Math.abs(i - at)] ?? 1)
    list.style.transition = "none"
    for (const r of rows) $(".tt", r).style.transition = "none"
    const was = list.style.translate
    const y = rows[at].offsetTop - list.offsetTop + rows[at].offsetHeight / 2 * size(at)
    const target = `0 ${Math.round($(".wheel").clientHeight * 0.46 - y - list.offsetTop)}px`
    const goal = rows[at]
    list.style.translate = target
    const spot = $(".sg", goal)
    const r = spot.getBoundingClientRect(), t = $(".tt", goal).getBoundingClientRect()
    const mark = [[r.left - 4, t.top + t.height * 0.2], [r.left + 7, t.top + t.height * 0.2], [r.left + 7, t.top + t.height * 0.82], [r.left - 4, t.top + t.height * 0.82]]
    if (!jump) { list.style.translate = was; void list.offsetWidth; list.style.transition = ""; for (const x2 of rows) $(".tt", x2).style.transition = ""; list.style.translate = target }
    const keep = cur.rect
    cur.rect = () => mark
    cur.to(goal, { jump })
    cur.rect = keep
  }

  // --- Course: a picker ---------------------------------------------------------------------------------
  const les = (l) => `<button class="les${l.n < 3 ? " is-done" : l.n === 3 ? " is-now" : ""}" role="option" data-act="les" data-n="${l.n}" data-sk><span class="at"></span><span class="no">${l.n}</span><span class="tt">${l.title}</span><span class="mi">${l.n < 3 ? "ok" : l.n === 3 ? "4/6" : `${l.minutes}m`}</span></button>`
  const course = () => `<div class="frame">${pageTabs("course")}<main class="pick"><section class="pane"><label class="ask-line"><span class="pr">&gt;</span><input id="flt" type="text" placeholder="Filter 45 lessons" autocomplete="off" spellcheck="false" aria-label="Filter lessons"><span class="of"><span class="js-of">45</span>/45</span></label><div class="scroll"><div class="list" role="listbox" aria-label="Lessons">${U.modules.map((m) => `<section><h2>${m.title}<span>${m.n === 1 ? "2 of 6" : m.lessons.length}</span></h2>${m.lessons.map(les).join("")}</section>`).join("")}<p class="none" hidden>No lesson matches. Backspace brings them back.</p></div></div></section>
      <section class="pane is-low look-pane"><div class="scroll look"><div class="sum"><span class="big js-done">15</span><span class="quiet">of ${U.totalSteps} steps<br>in Rust fundamentals</span></div><div class="only-wide"><div class="js-les" data-sk></div></div><button class="btn btn-main js-les-open" data-act="open-les">Continue <kbd>↵</kbd></button><p class="credit only-wide">Learn Rust from the ground up. Every example runs in your browser, and almost every step asks you to write or fix code.</p></div></section></main>
    ${stat("PICK", "Type to filter", `<span class="right keys"><kbd>↑ ↓</kbd> move</span><span class="right keys"><kbd>↵</kbd> open</span>`)}${credit}</div>`
  let les3 = 3
  const pickLes = (n, jump) => {
    les3 = n
    for (const b of $$(".les")) b.setAttribute("aria-selected", +b.dataset.n === n)
    const l = U.lessons[n - 1]
    $(".js-les").innerHTML = lookAt(l)
    $(".js-les-open").innerHTML = `${n === 3 ? "Continue" : n < 3 ? "Open again" : "Start"} <kbd>↵</kbd>`
    const row = $(`.les[data-n="${n}"]`)
    if (!row || !row.offsetWidth) return cur.hide()
    if (!jump) row.scrollIntoView({ block: "nearest" })
    cur.to($(".at", row), { jump })
  }
  const filter = (q) => {
    const words = q.toLowerCase().trim()
    let first = null, count = 0
    for (const b of $$(".les")) {
      const l = U.lessons[b.dataset.n - 1]
      const i = l.title.toLowerCase().indexOf(words)
      const hit = i >= 0 || U.modules[l.m].title.toLowerCase().includes(words)
      b.hidden = !hit
      $(".tt", b).innerHTML = words && i >= 0 ? `${U.esc(l.title.slice(0, i))}<mark>${U.esc(l.title.slice(i, i + words.length))}</mark>${U.esc(l.title.slice(i + words.length))}` : l.title
      if (hit) { count += 1; first ??= l.n }
    }
    for (const s of $$(".list section")) s.hidden = !$(".les:not([hidden])", s)
    $(".none").hidden = count > 0
    $(".js-of").textContent = count
    if (first) pickLes(words ? first : 3)
    else cur.hide()
  }

  // --- Exercise -------------------------------------------------------------------------------------------
  const exercise = () => `<div class="frame" id="f5">${lessonTabs(5)}<main class="ex" data-pane="task">
      <section class="pane help-pane"><div class="scroll help"><h1 data-sk>Fibonacci</h1><div data-sk>${U.brief}<p class="note">${U.note}</p></div>${U.hints.map((h, i) => `<div class="hint" data-n="${i + 1}" aria-hidden="true"><p>${h}</p></div>`).join("")}<div class="hint-row"><button class="txt js-hint" data-act="hint">Hint 1 of 2</button><button class="txt" data-act="solution">Show the solution</button></div></div></section>
      ${U.divider("split-side", "x", "Resize the instructions")}
      <div class="work"><section class="pane ed-pane"><div class="bar"><b>main.rs</b><span class="js-saved">saved</span></div><div id="ed" data-sk></div></section>
        <div class="acts"><span class="say" role="status"></span><button class="btn js-run" data-act="run">Run <kbd>Ctrl ↵</kbd></button><button class="btn btn-main js-check" data-act="check">Check <kbd>Ctrl ⇧ ↵</kbd></button></div>
        ${U.divider("split-out", "y", "Resize the results")}
        <div class="res"><section class="pane is-low"><div class="bar"><b>checks</b><span class="grow"></span><span class="js-tally">4 to pass</span></div><ol class="scroll qf">${U.checks.map((c, i) => `<li class="chk" data-i="${i}"><span class="at">${i + 1}</span><span>${c}</span><span class="dots" aria-hidden="true"></span><span class="end"></span><div class="why"></div></li>`).join("")}</ol></section>
          <section class="pane is-low"><div class="bar"><b>output</b><span class="grow"></span><span class="js-how"></span></div><div class="scroll out" id="out"></div></section></div></div>
      <div role="tablist" class="phone-tabs" aria-label="Parts of the exercise"><span class="thumb"></span><button role="tab" aria-selected="true" data-act="pane" data-pane="task">Task</button><button role="tab" aria-selected="false" data-act="pane" data-pane="code">Code</button><button role="tab" aria-selected="false" data-act="pane" data-pane="checks">Checks<i class="js-badge"></i></button></div>
    </main>${stat("NORMAL", "", `<span class="right">rust</span><span class="right js-pos"></span><span class="right"><span class="js-done">15</span>/${U.totalSteps}</span>`)}${U.credits(3)}</div>`

  const explainer = () => `<div class="frame" id="f1">${tabs(U.helloSteps.map((s, i) => tab(s, i + 1, 1, true, i ? `data-act="other2"` : "")).join(""))}<main class="xp">
      <section class="xp-main"><div class="bar"><b>main.rs</b><span>yours to change</span></div><div id="ed0" data-sk></div><div class="xp-run"><div class="out" id="out0"></div><button class="btn" data-act="run0">Run <kbd>Ctrl ↵</kbd></button><button class="btn btn-main" data-act="other2">Next: Print two lines</button></div>
        <ul class="facts">${U.facts.map(([f, t]) => `<li><button data-find='${f}' data-sk><code class="tok">${U.hl(f)}</code><span>${t}</span></button></li>`).join("")}</ul></section>
      <aside class="pane is-low scroll xp-side"><div class="xp-head"><h1 data-sk>Hello, World</h1><p class="xp-lead" data-sk>Let us jump into the simplest possible Rust program, a classic Hello World program.</p></div><div class="xp-more"><h2>More to explore</h2><div data-sk>${U.more}</div><h2>In this lesson</h2><ol class="xp-steps">${U.helloSteps.map((s, i) => `<li><button ${i ? `data-act="other2"` : `aria-current="step"`}><span class="n">✓</span><span>${s.title}</span><span class="quiet">${s.kind}</span></button></li>`).join("")}</ol></div></aside>
    </main>${stat("READ", `Point at a sentence to find it in the code`, `<span class="right">Types and values</span><span class="right">1/6</span>`)}${U.credits(2)}</div>`

  const quiz = () => `<div class="frame" id="f6">${lessonTabs(6)}<main class="qz" id="qz"></main>${stat("QUIZ", "", `<span class="right keys"><kbd>a b c d</kbd> pick</span><span class="right keys"><kbd>↵</kbd> check</span><span class="right"><span class="js-done">15</span>/${U.totalSteps}</span>`)}${U.credits(3)}</div>`
  const drawQuiz = (way) => {
    const q = U.quiz[U.state.q]
    picked = -1
    graded = null
    const box = $("#qz")
    box.innerHTML = `<section class="qz-ask"><p class="where"><span>When does fib panic?</span><span class="pips" aria-label="Question ${U.state.q + 1} of 3">${U.quiz.map((_, i) => `<span class="${i < U.state.q ? "ok" : i === U.state.q ? "on" : ""}">${i < U.state.q ? "✓" : i + 1}</span>`).join("")}</span></p><h1 class="ask" id="ask">${q.prompt}</h1></section>
      <div class="qz-body"><section class="qz-code">${q.code ? `<p class="quiet">${q.label ?? "main.rs"}</p><pre>${U.block(q.code)}</pre>` : ""}</section><div class="opts" role="radiogroup" aria-labelledby="ask">${q.options.map((o, i) => `<button class="opt" role="radio" aria-checked="false" data-act="pick" data-i="${i}"><i class="flood"></i><span class="key">${"abcd"[i]}</span><span class="strike">${o}</span><span class="say"></span></button>`).join("")}</div></div>
      <div class="acts"><span class="say"></span><button class="btn btn-main js-q" data-act="answer" disabled>Check <kbd>↵</kbd></button></div>`
    $("#f6 .stat").classList.remove("is-pass", "is-miss")
    $("#f6 .stat .msg").textContent = `Question ${U.state.q + 1} of 3`
    if (way) { anim($(".ask"), [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], { duration: 200, easing: "steps(18)" }); $$(".opt").forEach((o, i) => anim(o, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], { duration: 160, delay: 60 + i * 35, easing: "steps(14)" })) }
  }

  const count = () => { const n = U.done(); for (const el of $$(".js-done")) U.count(el, n, shown, 420); shown = n }
  const button = (el, html, act, pass) => {
    if (el.dataset.html === html) return
    el.dataset.html = html
    el.dataset.act = act
    el.innerHTML = html
    el.classList.toggle("is-pass", Boolean(pass))
    if (pass) anim(el, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], { duration: 160, easing: "steps(10)" })
  }
  const out = (kind, text, box = $("#out")) => {
    const how = $("#f5 .js-how")
    if (box.id === "out") how.textContent = { busy: "compiling", ok: "finished", panic: "panicked", error: "does not compile", none: "" }[kind]
    box.innerHTML = kind === "none" ? `<p class="empty">Nothing printed yet. Run shows what <code>main</code> prints.</p>` : kind === "busy" ? `<pre><span class="spin"></span></pre>` : `<pre>${text}</pre>`
    if (kind !== "none" && kind !== "busy") anim($("pre", box), [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], { duration: 160, easing: "steps(12)" })
  }
  const compiler = (message, line) => `<b class="t-bad">error</b>: ${U.esc(message)}\n  <span class="quiet">--&gt; main.rs:${line}</span>`
  const statSay = (id, text, cls) => { const s = $(`${id} .stat`); s.classList.remove("is-pass", "is-miss"); if (cls) s.classList.add(cls); $(".msg", s).textContent = text }
  const tidy = () => {
    for (const r of $$(".chk")) { delete r.dataset.is; $(".why", r).innerHTML = "" }
    $(".js-tally").textContent = "4 to pass"
    $("#f5 .acts .say").textContent = ""
    $(".js-badge").textContent = ""
    statSay("#f5", "")
    $("#f5 .buf.is-ready")?.classList.remove("is-ready")
    button($(".js-check"), "Check <kbd>Ctrl ⇧ ↵</kbd>", "check")
    $(".js-check").classList.remove("is-down")
  }

  /** The mark, drawn in character cells. The triangle runs in from the left edge and locks into the u. */
  const cellMark = (canvas) => {
    const ctx = canvas.getContext("2d")
    const css = getComputedStyle(U.root)
    const color = (n) => css.getPropertyValue(n).trim()
    const box = canvas.getBoundingClientRect()
    const dpr = Math.min(2, devicePixelRatio)
    canvas.width = box.width * dpr
    canvas.height = box.height * dpr
    ctx.scale(dpr, dpr)
    const ch = Math.max(5, Math.min(box.width, box.height) / 74), cw = ch * 0.55
    const cols = Math.floor(box.width / cw), rows = Math.floor(box.height / ch)
    const size = Math.min(box.width, box.height) * 0.62, unit = size / 18
    const ox = (box.width - size) / 2, oy = (box.height - size) / 2
    const u = new Path2D("M2 2h3.8v7.5a3 3 0 0 0 4.67 2.49L14.98 8.96A6.5 6.5 0 1 1 2 9.5z")
    const probe = document.createElement("canvas").getContext("2d")
    const inU = (x, y) => probe.isPointInPath(u, x, y)
    const inRun = (x, y, dx) => { const k = x - dx - 11, m = (y - 2) / 8.6; return k >= 0 && m >= 0 && m <= 1 && k <= 6.4 * (1 - Math.abs(m - 0.5) * 2) }
    const cover = (test, i, j, dx) => { let n = 0; for (const a of [0.2, 0.5, 0.8]) for (const b of [0.2, 0.5, 0.8]) if (test(((i + a) * cw - ox) / unit, ((j + b) * ch - oy) / unit, dx)) n += 1; return n / 9 }
    const glyph = (i, j, c, tone) => { ctx.globalAlpha = c > 0.75 ? 1 : c > 0.4 ? 0.72 : c > 0.12 ? 0.36 : 0; ctx.fillStyle = tone; ctx.fillRect(i * cw + 0.4, j * ch + 0.4, cw - 0.8, ch - 0.8) }
    const uCells = []
    for (let j = 0; j < rows; j += 1) for (let i = 0; i < cols; i += 1) { const c = cover(inU, i, j, 0); if (c > 0.12) uCells.push([i, j, c]) }
    const ink = color("--ink"), pass = color("--pass"), faint = color("--faint")
    const from = -ox / unit - 20
    const frame = (dx, trail) => {
      ctx.clearRect(0, 0, box.width, box.height)
      const top = Math.floor((oy + 2 * unit) / ch), bottom = Math.ceil((oy + 10.6 * unit) / ch)
      if (trail > 0) { const tip = (ox + (11 + dx) * unit) / cw; for (let j = top; j <= bottom; j += 1) for (let i = Math.max(0, Math.floor(tip - trail)); i < tip; i += 1) if ((i * 7 + j * 13) % 5 < 2) glyph(i, j, 0.2, faint) }
      for (const [i, j, c] of uCells) glyph(i, j, c, ink)
      for (let j = top - 1; j <= bottom + 1; j += 1) for (let i = Math.max(0, Math.floor((ox + (10 + dx) * unit) / cw)); i <= (ox + (18 + dx) * unit) / cw; i += 1) { const c = cover(inRun, i, j, dx); if (c > 0.12) glyph(i, j, c, pass) }
    }
    if (U.calm()) return frame(0, 0)
    const start = performance.now()
    const total = 640
    const step = (now) => {
      if (!canvas.isConnected) return
      const t = Math.min(1, (now - start) / total)
      const a = t < 0.68 ? 1 - (1 - t / 0.68) ** 2.2 : 1
      const over = t < 0.68 ? 0 : Math.sin(((t - 0.68) / 0.32) * Math.PI) * 1.1 * (1 - (t - 0.68) / 0.5)
      frame(from * (1 - a) + over, (1 - t) * 60)
      if (t < 1) requestAnimationFrame(step)
      else frame(0, 0)
    }
    requestAnimationFrame(step)
  }
  const finish = () => {
    U.state.finished = true
    count()
    cur.hide()
    const el = document.createElement("div")
    el.id = "fin"
    el.innerHTML = `<canvas aria-hidden="true"></canvas><div class="txtside"><p class="quiet">"arithmetic-and-fibonacci" 6 steps, 3 exercises</p><h1 tabindex="-1">Lesson 3, written</h1><ul>${U.objectives.map((o) => `<li>${o}</li>`).join("")}</ul><div class="go"><button class="btn btn-main" data-act="leave">Next: Blocks, if and match <kbd>↵</kbd></button><span class="quiet">22 minutes</span></div></div>`
    document.body.append(el)
    $(".go .btn", el).focus({ preventScroll: true })
    U.say("Lesson 3 finished")
    cellMark($("canvas", el))
    ;[$("h1", el), ...$$("li", el), $(".go", el)].forEach((x, i) => anim(x, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 -1ch 0 -1ch)" }], { duration: 220, delay: 180 + i * 55, easing: "steps(18)" }))
  }

  const openLes = (n) => (n === 3 ? U.go("exercise") : n === 2 ? U.go("explainer") : U.act("lesson"))
  const api = {
    get editor() { return editor },
    mount() {
      $("#app").innerHTML = `<div data-view="home">${home()}</div><div data-view="course">${course()}</div><div data-view="explainer">${explainer()}</div><div data-view="exercise">${exercise()}</div><div data-view="quiz">${quiz()}</div><svg id="cur" aria-hidden="true"><polygon points=""/></svg>${U.dialogs()}`
      editor = U.makeEditor($("#ed"), {
        at: U.attemptAt,
        onMode: (s) => {
          const m = $("#f5 .js-mode")
          m.textContent = s.vim ? (s.mode === "command" ? "COMMAND" : s.mode.toUpperCase()) : "EDIT"
          m.dataset.m = s.mode
          $("#f5 .js-pos").textContent = `${s.line}:${s.col}`
          if (s.mode === "command") $("#f5 .stat .msg").textContent = `:${s.cmd}`
          else if (s.message || s.pending || $("#f5 .stat .msg").textContent.startsWith(":")) $("#f5 .stat .msg").textContent = s.message || s.pending
        },
        onEdit: () => api.edited(),
      })
      editor.area.addEventListener("focus", () => cur.hide())
      hello = U.makeEditor($("#ed0"), { code: U.hello, first: 1, fold: false, at: 26, onEdit: () => out("none", "", $("#out0")) })
      U.lens($(".facts"), $("#ed0"))
      out("none", "")
      out("ok", "Hello 🌍!", $("#out0"))
      U.split($(".split-side"), { box: $(".ex"), name: "--w1", min: () => 280, max: (n) => n * 0.6, base: () => $(".help-pane").offsetWidth })
      U.split($(".split-out"), { box: $(".work"), axis: "y", from: "end", name: "--h-out", min: () => 60, max: (n) => n * 0.7, base: () => $(".res").offsetHeight })
      drawQuiz()
      $("#flt").addEventListener("input", (e) => filter(e.target.value))
      addEventListener("resize", () => { if (U.state.view === "home") drawHome(at, true); else if (U.state.view === "course") pickLes(les3, true); else cur.hide() })
      document.addEventListener("scroll", () => { if (cur.el && U.state.view !== "home") cur.to(cur.el, { jump: true }) }, { capture: true, passive: true })
      $(".wheel").addEventListener("wheel", (e) => { if (innerWidth < 1000) return; e.preventDefault(); api.turned = (api.turned ?? 0) + e.deltaY; if (Math.abs(api.turned) > 60) { drawHome(at + Math.sign(api.turned)); api.turned = 0 } }, { passive: false })
      document.addEventListener("keydown", (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || $("dialog[open]") || $(".me.is-open") || $("#fin")) return
        const v = U.state.view
        const down = e.key === "ArrowDown", up = e.key === "ArrowUp"
        if (v === "home" && !e.target.closest(".map,.look,.tabs")) {
          if (down || e.key === "j") { e.preventDefault(); drawHome(at + 1) }
          else if (up || e.key === "k") { e.preventDefault(); drawHome(at - 1) }
          else if (e.key === "Enter") { e.preventDefault(); api.acts.open() }
        } else if (v === "course" && e.target.id === "flt") {
          const seen = $$(".les:not([hidden])").map((b) => +b.dataset.n)
          if (down || up) { e.preventDefault(); if (seen.length) pickLes(seen[(seen.indexOf(les3) + (down ? 1 : seen.length - 1)) % seen.length]) }
          if (e.key === "Enter" && seen.length) openLes(les3)
        } else if (v === "quiz") {
          const i = "abcd".indexOf(e.key)
          const opt = i >= 0 && $$(".opt")[i]
          if (opt) opt.click()
          if (e.key === "Enter" && !e.target.closest(".js-q,.tabs,.cred")) { e.preventDefault(); $(".js-q").click() }
        }
      })
    },
    edited() { U.stop(); if ($(".js-check").dataset.act === "next" || $$(".chk").some((r) => r.dataset.is) || $(".js-check").classList.contains("is-down")) tidy() },
    vimmed() {},
    canGoOn: () => $(".js-check").dataset.act === "next",
    enter(view, move) {
      count()
      cur.hide()
      const later = move === "load" ? 0 : 20
      requestAnimationFrame(() => { for (const seg of $$(".phone-tabs")) { const on = $("[aria-selected=true]", seg); if (on?.offsetWidth) U.pick(seg, on) } })
      if (view === "home") document.fonts.ready.then(() => setTimeout(() => { if (U.state.view === "home") drawHome(lines.findIndex((l) => l.now), true) }, later))
      if (view === "course") setTimeout(() => { $("#flt").value = ""; filter(""); if (innerWidth > 1000) $("#flt").focus({ preventScroll: true }) }, later)
      if (view === "exercise") setTimeout(() => { if (innerWidth > 720 && !$("dialog[open]")) editor.area.focus({ preventScroll: true }) }, 30)
      if (view === "quiz" && graded === null) drawQuiz()
    },
    hint(n) {
      const h = $(`.hint[data-n="${n}"]`)
      h.setAttribute("aria-hidden", "false")
      const b = $(".js-hint")
      if (n >= 2) b.hidden = true
      else b.textContent = "Hint 2 of 2"
      anim($("p", h), [{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0)" }], { duration: 220, easing: "steps(8)" })
      setTimeout(() => h.scrollIntoView({ block: "nearest" }), 210)
    },
    async run() {
      U.stop()
      if (U.state.view === "explainer") return api.acts.run0()
      out("busy")
      $(".js-run").classList.add("is-down")
      if (innerWidth <= 720) api.acts.pane($("[role=tab][data-pane=checks]"))
      await U.sleep(320)
      $(".js-run").classList.remove("is-down")
      const r = U.grade(editor.code)
      if (r.compile) return api.broken(r.compile)
      out(r.panicked ? "panic" : "ok", U.esc(r.printed))
      U.say(r.printed)
    },
    broken(c) { tidy(); out("error", compiler(c.message, c.line + 21)); editor.diag(c.line, U.esc(c.message)); statSay("#f5", "The compiler stopped before the checks", "is-miss") },
    async check() {
      const btn = $(".js-check")
      tidy()
      editor.diag()
      if (innerWidth <= 720) api.acts.pane($("[role=tab][data-pane=checks]"))
      const start = $("#ed .ed-cursor")
      if (start.getBoundingClientRect().width) cur.to(start, { jump: true })
      await U.check(editor.code, {
        gap: 34,
        compiling: () => { btn.classList.add("is-down"); out("busy"); statSay("#f5", "Compiling"); cur.to($(".chk .at")) },
        each: async (i, r, live) => {
          const row = $$(".chk")[i]
          row.scrollIntoView({ block: "nearest" })
          cur.to($(".at", row))
          row.dataset.is = "turn"
          const dots = $(".dots", row)
          // The leader runs like a line of test output. A failing one stops where it stands.
          anim(dots, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: r.ok ? "inset(0 0 0 0)" : "inset(0 calc(100% - 9ch) 0 0)" }], { duration: r.ok ? 110 : 90, easing: `steps(${r.ok ? 14 : 5})` })
          await U.sleep(r.ok ? 105 : 130)
          if (!live()) return
          row.dataset.is = r.ok ? "pass" : "fail"
        },
        broken: (c) => { cur.hide(); api.broken(c) },
        done: (rep) => {
          btn.classList.remove("is-down")
          out(rep.panicked ? "panic" : "ok", U.esc(rep.printed))
          $(".js-tally").textContent = `${rep.passed} of 4 ok`
          $(".js-badge").textContent = `${rep.passed}/4`
          if (rep.passed === 4) {
            U.state.solved = true
            count()
            statSay("#f5", "All checks passed. Well done.", "is-pass")
            button(btn, "Next step <kbd>Ctrl ⇧ ↵</kbd>", "next", true)
            const next = $$("#f5 .buf")[5]
            next.classList.add("is-ready")
            if (next.offsetWidth) { cur.to($(".n", next)); setTimeout(() => { if (cur.el === $(".n", next)) cur.home() }, 420) } else cur.hide()
            U.say("All checks passed")
            return
          }
          const r = rep.results[rep.first]
          if (!r.hidden) $(".why", $$(".chk")[rep.first]).innerHTML = `expected <i>${U.esc(r.expected)}</i>, your code gave <span class="got">${U.esc(r.got)}</span>`
          const small = rep.results[2].ok ? r : rep.results[2]
          if (small.label) editor.diag(rep.line, `<b>${small.label}</b> should be ${small.expected}, this gives ${U.esc(small.got)}`)
          statSay("#f5", rep.passed ? `${rep.passed} ok. The cursor is at the line to look at first.` : "Not yet. The cursor is at the line to look at first.", "is-miss")
          // The cursor leaves the list and goes to the line that explains the failure.
          editor.lineEl(rep.line)?.scrollIntoView({ block: "nearest" })
          const spot = $(".ed-no", editor.lineEl(rep.line))
          if (spot?.offsetWidth) { cur.to(spot); setTimeout(() => cur.home(), 380) } else cur.hide()
          U.say(`${rep.passed} of 4 checks passed`)
        },
      })
    },
    next() { U.go("quiz", "step") },
    reset() { editor.set(U.attempt, U.attemptAt); tidy(); out("none", ""); for (const h of $$(".hint")) h.setAttribute("aria-hidden", "true"); $(".js-hint").hidden = false; $(".js-hint").textContent = "Hint 1 of 2"; $("#fin")?.remove(); drawQuiz() },
    acts: {
      other2: () => U.toast("Only step 1 of this lesson is built in this prototype."),
      line: (el) => { if (+el.dataset.i === at) api.acts.open(); else drawHome(+el.dataset.i) },
      open() { const x = lines[at]; if (x.go) U.go(x.go); else if (x.l) openLes(x.l.n); else U.act("other") },
      les: (el) => { if (+el.dataset.n === les3) openLes(les3); else pickLes(+el.dataset.n) },
      "open-les": () => openLes(les3),
      async run0() {
        const box = $("#out0")
        out("busy", "", box)
        await U.sleep(300)
        const r = U.printed(hello.code)
        if (r.error) { hello.diag(r.line, U.esc(r.error)); out("error", compiler(r.error, r.line + 1), box) } else { hello.diag(); out("ok", U.esc(r.text), box) }
      },
      pane(el) { $(".ex").dataset.pane = el.dataset.pane; U.pick(el.parentElement, el); if (el.dataset.pane === "code") editor.paint() },
      pick(el) {
        if (graded === true) return
        graded = null
        picked = +el.dataset.i
        for (const o of $$(".opt")) { o.setAttribute("aria-checked", o === el); o.classList.remove("is-wrong"); $(".say", o).innerHTML = "" }
        cur.to($(".key", el))
        const mine = el
        setTimeout(() => { if (cur.el === $(".key", mine)) cur.hide() }, 240)
        $(".js-q").disabled = false
        statSay("#f6", `Question ${U.state.q + 1} of 3`)
      },
      answer() {
        const q = U.quiz[U.state.q]
        const el = $$(".opt")[picked]
        const right = picked === q.answer
        graded = right
        el.classList.add(right ? "is-right" : "is-wrong")
        $(".say", el).innerHTML = right ? q.explanation : q.feedback[picked]
        statSay("#f6", right ? "Right" : "Not that one. Pick again.", right ? "is-pass" : "is-miss")
        if (right) button($(".js-q"), `${U.state.q < 2 ? "Next question" : "Finish the lesson"} <kbd>↵</kbd>`, "onward", true)
        else { anim(el, [{ transform: "none" }, { transform: "translateX(2ch)" }, { transform: "translateX(1ch)" }, { transform: "none" }], { duration: 180, easing: "steps(3)" }); $(".js-q").disabled = true }
        U.say(right ? "Right" : "Not that one")
      },
      onward() { if (U.state.q < 2) { U.state.q += 1; drawQuiz(true) } else finish() },
      leave() { $("#fin").remove(); U.go("course") },
    },
  }
  return api
})()
U.boot(D)
