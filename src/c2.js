const D = (() => {
  const { $, $$, anim } = U
  let editor, hello, picked = -1, graded = null, shown = 0
  const narrow = () => innerWidth < 1100

  const tone = (name) => getComputedStyle(U.root).getPropertyValue(name).trim()
  //@include cloth-stitch.js

  //@include cloth-wave.js

  // --- Words for every state --------------------------------------------------------------------------------
  const shape = {
    todo: `<circle cx="8" cy="8" r="6"/>`,
    now: `<circle cx="8" cy="8" r="6"/><path class="full" d="M8 2a6 6 0 0 0 0 12z"/>`,
    done: `<circle class="full" cx="8" cy="8" r="6.4"/><path class="cut" d="M5.2 8.3l2 2 3.7-4.3"/>`,
    miss: `<circle class="full" cx="8" cy="8" r="6.4"/><path class="cut" d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4"/>`,
    busy: `<path d="M8 2a6 6 0 1 1-6 6"/>`,
  }
  const st = (kind, word) => `<span class="st st-${kind}"><svg viewBox="0 0 16 16" aria-hidden="true">${shape[kind]}</svg><span>${word}</span></span>`
  const loading = `<span class="st st-busy ld"><svg viewBox="0 0 16 16" aria-hidden="true">${shape.busy}</svg><span>Loading</span></span>`
  const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
  const time = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`)
  const inside = (l) => {
    const n = (c) => [...l.steps].filter((s) => c.includes(s)).length
    return [n("E") && `${n("E")} to read`, n("XG") && many(n("XG"), "exercise"), n("Q") && many(n("Q"), "quiz", "quizzes")].filter(Boolean).join(", ")
  }
  const lessonDone = () => 4 + (U.state?.solved ? 1 : 0) + (U.state?.finished ? 1 : 0)
  const lessonState = (l) => (l.n < 3 || (l.n === 3 && U.state?.finished) ? st("done", "Done") : l.n === 3 ? st("now", `${lessonDone()} of 6 steps`) : st("todo", "Not started"))
  const modState = (m) => (m.n === 1 ? st("now", `${U.state?.finished ? 3 : 2} of 6 lessons`) : st("todo", "Not started"))
  const lessonAct = (l) => (l.n === 3 ? `data-go="exercise"` : l.n === 2 ? `data-go="explainer"` : `data-act="lesson"`)

  // --- The one stitched progress of a screen ----------------------------------------------------------------
  /** parts: [columns, state] in order. Sewn is done, gold is the step you are on, dots are still to come. */
  const cloths = []
  const stitches = (cv, parts, { gap = 1, rows = 3 } = {}) => {
    const api = {
      cv, fresh: -1,
      draw(ms = 1e6) {
        const view = fit(cv)
        if (!view) return false
        const { g, w, h } = view, css = getComputedStyle(cv), tint = (n) => css.getPropertyValue(n).trim(), list = parts(), total = list.reduce((n, p) => n + p[0], 0) + (list.length - 1) * gap
        const s = Math.min(h / rows, w / total), color = { done: tint("--sewn"), now: tint("--sewing") }, pale = tint("--unsewn")
        let at = 0, busy = false
        list.forEach(([n, state], i) => {
          for (let x = 0; x < n; x += 1) for (let y = 0; y < rows; y += 1) {
            if (state === "todo") { chart(g, (at + x) * s, y * s, s, pale); continue }
            const t = i === api.fresh ? (ms - x * 40 - y * 14) / 110 : 2
            if (t < 1) busy = true
            cross(g, (at + x) * s, y * s, s, color[state], t)
          }
          at += n + gap
        })
        return busy
      },
      sew(i) { api.fresh = i; play(cv, (ms) => api.draw(ms)) },
    }
    cloths.push(api)
    return api
  }

  // --- Frame ------------------------------------------------------------------------------------------------
  const chevron = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg>`
  const top = (inner) => `<header class="top"><button class="home-btn" data-go="home" aria-label="umilka, home">${U.logo()}</button>${inner}${U.searchBtn()}${U.profile().replace(`class="me"`, `class="me me-acc"`).replace("</svg></button>", `</svg><span class="w">Account</span></button>`)}</header>`
  const links = (now) => top(`<nav class="crumbs links" aria-label="Pages">${[["home", "Home"], ["course", "Rust fundamentals"]].map(([v, t]) => `<button data-go="${v}" ${v === now ? `aria-current="page"` : ""}>${t}</button>`).join("")}</nav>`)
  const crumbs = (lesson, rows) => top(`<nav class="crumbs" aria-label="Where you are"><button data-go="course">Rust fundamentals</button><span class="sep" aria-hidden="true">›</span><div class="me steps-me"><button class="steps-btn" data-act="profile" aria-haspopup="menu" aria-expanded="false"><span>${lesson}</span>${chevron}</button><div class="me-menu" role="menu" aria-label="Steps in this lesson" inert>${rows}<button class="up" role="menuitem" data-go="course">All lessons</button></div></div></nav>`)
  const stepRows = (list, now, go, state) => list.map((s, i) => `<button role="menuitem" ${go(i)} ${i === now ? `aria-current="step"` : ""}><span>${i + 1}</span><span>${s.title}</span><span class="kd quiet">${s.kind}</span><span class="js-s${i + 1}">${state(i)}</span></button>`).join("")
  const foot = (n, back, next, words) => `<footer class="foot${words ? " is-done" : ""}"><canvas class="wash" aria-hidden="true"></canvas><button class="btn" ${back}>${U.icon("left")}Back</button><p class="where"><span>Step ${n} of 6<span class="more js-more">${words}</span></span><canvas class="segs" aria-hidden="true"></canvas></p>${next}</footer>`
  const kindLine = (kind, state) => `<p class="kind">${loading}<b>${kind}</b><span class="js-state">${state}</span></p>`

  const [intro, job, how] = U.brief.match(/<p>[\s\S]*?<\/p>/g)
  const stateOf = (i) => (i < 4 || (i === 4 && U.state?.solved) || (i === 5 && U.state?.finished) ? st("done", "Done") : i === 4 ? st("now", "In progress") : st("todo", "Not started"))
  const goStep = (i) => (i === 4 ? `data-go="exercise"` : i === 5 ? `data-go="quiz"` : `data-act="other"`)
  const outPane = (id) => `<section class="out-pane" aria-label="Output"><div class="bar-h"><h2>Output</h2><span class="js-how"></span></div><div class="out" id="${id}" role="status" tabindex="0" aria-label="Output of your program"></div></section>`
  const kbd = (k) => `<kbd>${U.keys(k)}</kbd>`

  const exercise = () => `<div class="lesson" id="f5">${crumbs("Arithmetic, inference and Fibonacci", stepRows(U.steps, 4, goStep, stateOf))}<main class="ls ex">
      <section class="read" aria-label="Instructions"><div class="about prose">${kindLine("Exercise", st("now", "In progress"))}<h1 data-sk>Fibonacci</h1><div data-sk>${intro}</div></div>
        <section class="group task prose"><h2>Task</h2><div data-sk>${job}${how}<p class="note"><b>Note:</b> ${U.note}</p></div></section>
        <section class="group results"><div class="head-row"><h2>Checks</h2><span class="js-tally">4 checks</span></div><ol class="js-checks" data-sk></ol>
          ${U.hints.map((h, i) => `<div class="hint prose" data-n="${i + 1}" aria-hidden="true"><h3>Hint ${i + 1}</h3><p>${h}</p></div>`).join("")}<div class="helps"><button class="txt js-hint" data-act="hint">Show hint 1 of 2</button><button class="txt" data-act="solution">Show the solution</button></div></section>${U.credits(3)}</section>
      ${U.divider("split-side", "x", "Resize the instructions")}
      <div class="work"><section class="ed-pane" aria-label="Editor"><div class="bar-h"><h2>main.rs</h2><span class="quiet js-saved">Saved</span></div><div id="ed" data-sk></div><div class="ed-status"><b class="js-mode"></b><span class="grow js-vmsg"></span><span class="js-pos"></span></div></section>
        <div class="strip js-strip"><button class="btn js-run" data-act="run">Run ${kbd("Ctrl ↵")}</button><button class="btn btn-main js-check" data-act="check">Check ${kbd("Ctrl ⇧ ↵")}</button><p class="say" role="status"></p></div>
        ${U.divider("split-low", "y", "Resize the output")}${U.divider("split-wide", "x", "Resize the output")}${outPane("out")}</div>
    </main>${foot(5, `data-act="other"`, `<button class="btn js-next" data-go="quiz" data-kind="step">Next${U.icon("right")}</button>`, "")}</div>`

  const explainer = () => `<div class="lesson" id="f1">${crumbs("Types and values", stepRows(U.helloSteps, 0, (i) => (i ? `data-act="other2"` : `data-go="explainer"`), () => st("done", "Done")))}<main class="ls xp">
      <section class="read" aria-label="Text"><div class="about prose">${kindLine("Read", st("done", "Done"))}<h1 data-sk>Hello, World</h1><p data-sk>Let us jump into the simplest possible Rust program, a classic Hello World program.</p></div>
        <section class="group"><h2>What you see</h2><ul class="parts">${U.facts.map(([f, t]) => `<li><button class="part" data-find='${f}' data-sk><code class="tok">${U.esc(f)}</code><span>${t}</span></button></li>`).join("")}</ul></section>
        <details class="group"><summary>${chevron}<h2>More to explore</h2></summary><div class="prose">${U.more}</div></details>${U.credits(2)}</section>
      ${U.divider("split-side", "x", "Resize the text")}
      <div class="work"><section class="ed-pane" aria-label="Example"><div class="bar-h"><h2>Example</h2><span class="quiet">main.rs, yours to change</span></div><div id="ed0" data-sk></div></section>
        <div class="strip"><button class="btn js-run0" data-act="run0">Run ${kbd("Ctrl ↵")}</button><p class="say" role="status"></p></div>
        ${U.divider("split-low", "y", "Resize the output")}${U.divider("split-wide", "x", "Resize the output")}${outPane("out0")}</div><svg id="yarn" aria-hidden="true"><path/></svg>
    </main>${foot(1, `data-go="course"`, `<button class="btn btn-main" data-act="other2">Next${U.icon("right")}</button>`, ", done")}</div>`

  const quiz = () => `<div class="lesson" id="f6">${crumbs("Arithmetic, inference and Fibonacci", stepRows(U.steps, 5, goStep, stateOf))}<main class="ls qz" id="qz"></main>${foot(6, `data-go="exercise"`, `<button class="btn js-next" data-act="finish"><span>Finish<span class="far"> lesson</span></span>${U.icon("right")}</button>`, "")}</div>`
  const drawQuiz = (way) => {
    const q = U.quiz[U.state.q]
    picked = -1
    graded = null
    $("#qz").innerHTML = `<section class="read" aria-label="Question"><div class="about">${kindLine("Quiz", U.state.finished ? st("done", "Done") : st("now", "In progress"))}<h1 data-sk>When does fib panic?</h1></div>
        <section class="group"><h2 class="js-qn">Question ${U.state.q + 1} of 3</h2><p class="ask" id="ask" data-sk>${q.prompt}</p></section><section class="group q-code"><h2>${q.label ?? "The program"}</h2><pre data-sk>${U.block(q.code)}</pre></section>${U.credits(3)}</section>
      ${U.divider("split-side", "x", "Resize the question")}
      <section class="answers" aria-label="Answers"><h2>Choose one answer</h2><div class="opts" role="radiogroup" aria-labelledby="ask">${q.options.map((o, i) => `<button class="opt" role="radio" aria-checked="false" data-act="pick" data-i="${i}" data-sk><span class="key">${"ABCD"[i]}</span><span class="val">${o}</span><span class="mark"></span><span class="say"></span></button>`).join("")}</div>
        <div class="strip js-strip"><button class="btn btn-main js-q" data-act="answer">Check answer ${kbd("↵")}</button><p class="say" role="status"></p></div></section>`
    resizable("#qz")
    if (way) { anim($("#qz .q-code").previousElementSibling, slide(40), 260); $$(".opt").forEach((o, i) => anim(o, slide(56), { duration: 260, delay: i * 30 })) }
  }
  const slide = (px) => [{ transform: `translateX(${px}px)`, opacity: 0 }, { transform: "none", opacity: 1 }]

  const home = () => `<div class="page">${links("home")}<main class="hm">
      <section class="go-on" aria-labelledby="go-h"><div><h2 id="go-h">Pick up where you left off</h2><p class="kind">${loading}<span>Exercise, step 5 of 6</span></p><h1 data-sk>Fibonacci</h1><p class="in" data-sk>In the lesson Arithmetic, inference and Fibonacci, part of Rust fundamentals.</p><div class="sofar"><span><span class="js-ldone">4</span> of 6 steps done</span><canvas class="segs js-home-segs" aria-hidden="true"></canvas></div><button class="btn btn-main" data-go="exercise">Continue${U.icon("right")}</button></div>
        <div class="mine"><h3>Your code so far</h3><pre data-sk>${U.block(U.attempt.split("\n").slice(0, 9).join("\n"))}</pre></div></section>
      <section class="next-up"><h2>Up next</h2><ul class="rows">${[["When does fib panic?", "Quiz", "3 min", `data-go="quiz"`], ...U.lessons.slice(3, 5).map((l) => [l.title, "Lesson", time(l.minutes), `data-act="lesson"`])].map(([t, k, m, go]) => `<li><button ${go} data-sk><span class="nm">${t}</span><span>${k}</span><span class="quiet">${m}</span>${chevron}</button></li>`).join("")}</ul></section>
      <section class="course-of"><h2>Your course</h2><p class="sum"><b>Rust fundamentals</b>, <span class="js-done">15</span> of ${U.totalSteps} steps done</p><ul class="rows">${U.modules.map((m) => `<li><button data-act="module" data-n="${m.n}" data-sk ${m.n === 1 ? `aria-current="true"` : ""}><span class="nm">${m.title}</span><span class="quiet">${many(m.lessons.length, "lesson")}</span>${modState(m)}</button></li>`).join("")}</ul><button class="txt" data-go="course">See all lessons</button></section>
    </main></div>`

  const course = () => `<div class="page">${links("course")}<main class="crs">
      <header class="crs-head"><div>${`<p class="kind">${loading}<span>Course</span></p>`}<h1>Rust fundamentals</h1><p class="lead">Learn Rust from the ground up. Every example runs in your browser, and almost every step asks you to write or fix code.</p><div class="sofar"><span><span class="js-done">15</span> of ${U.totalSteps} steps, <span class="js-lessons">2</span> of 45 lessons done</span><canvas class="segs js-course-segs" aria-hidden="true"></canvas></div></div>
        <section class="go-small" aria-label="Continue"><span>Exercise, step 5 of 6</span><span class="nm">Fibonacci</span><button class="btn btn-main" data-go="exercise">Continue${U.icon("right")}</button></section></header>
      <nav class="toc" aria-labelledby="toc-h"><h2 id="toc-h">Modules</h2>${U.modules.map((m) => `<button data-act="module" data-n="${m.n}"><span>${m.title}</span></button>`).join("")}</nav>
      <section aria-labelledby="mods-h"><h2 class="mods-h" id="mods-h">Lessons</h2><div class="mods">${U.modules.map((m) => `<section class="mod" data-n="${m.n}"><h3><button class="grid5" data-act="fold" aria-expanded="${m.n === 1}" aria-controls="mod-${m.n}">${chevron}<span class="nm">${m.title}</span><span>${many(m.lessons.length, "lesson")}</span><span>${time(m.lessons.reduce((n, l) => n + l.minutes, 0))}</span>${modState(m)}</button></h3><ol class="list" id="mod-${m.n}" ${m.n === 1 ? "" : "hidden"}>${m.lessons.map((l) => `<li><button class="les grid5${l.n === 3 ? " is-now" : ""}" ${lessonAct(l)} data-sk><span class="no">${l.n}</span><span class="nm">${l.title}</span><span class="quiet">${inside(l)}</span><span class="quiet">${time(l.minutes)}</span><span class="js-l${l.n}">${lessonState(l)}</span></button></li>`).join("")}</ol></section>`).join("")}</div>
      <p class="cred">Rust fundamentals is an independent adaptation of <a href="https://github.com/google/comprehensive-rust" target="_blank" rel="noopener noreferrer">Comprehensive Rust</a> by Google LLC and contributors. Text CC BY 4.0, code Apache 2.0.</p></section>
    </main></div>`

  // --- Checks ----------------------------------------------------------------------------------------------
  const why = (r) => (r.hidden ? `<p>This check tries values you have not seen.</p>` : `<dl><dt>Expected</dt><dd><code>${U.esc(`${r.label === "Printed" ? "" : `${r.label} = `}${r.expected}`)}</code></dd><dt>Your code gave</dt><dd><code class="got">${U.esc(`${r.label === "Printed" ? "" : `${r.label} = `}${r.got}`)}</code></dd></dl>`)
  const checkRow = (i, state, r) => {
    const word = { todo: "Not run", busy: "Running", done: "Passed", miss: "Failed" }[state]
    const inner = `<span class="nm">${U.checks[i]}${state === "miss" ? chevron : ""}</span>${st(state, word)}`
    return state === "miss" ? `<button class="row" data-act="why" aria-expanded="false">${inner}</button><div class="why" hidden>${why(r)}</div>` : `<div class="row">${inner}</div>`
  }
  const setCheck = (i, state, r) => { const li = $$(".chk")[i]; li.dataset.is = state; li.innerHTML = `${checkRow(i, state, r)}<i class="sewn" aria-hidden="true"></i>` }
  const openWhy = (li, on) => { const b = $(".row", li); b.setAttribute("aria-expanded", on); $(".why", li).hidden = !on }

  const count = () => {
    const n = U.done()
    for (const el of $$(".js-done")) U.count(el, n, shown, 480)
    shown = n
    for (const el of $$(".js-ldone")) el.textContent = lessonDone()
    $(".js-lessons").textContent = U.state.finished ? 3 : 2
    for (const id of ["#f5", "#f6"]) U.steps.forEach((_, i) => { $(`${id} .js-s${i + 1}`).innerHTML = stateOf(i) })
    $(".js-l3").innerHTML = lessonState(U.lessons[2])
    for (const el of $$(".js-done5")) el.textContent = lessonDone()
  }
  const setHow = (box, kind) => { $(".js-how", box.closest(".out-pane")).innerHTML = { busy: st("busy", "Compiling"), ok: st("done", "Finished"), panic: st("miss", "Panicked"), error: st("miss", "Does not compile"), none: st("todo", "Not run") }[kind] }
  const out = (kind, text, box = $("#out")) => {
    setHow(box, kind)
    box.innerHTML = kind === "none" ? `<p class="quiet">Press Run to see what your program prints.</p>` : kind === "busy" ? "" : `<pre>${text}</pre>`
    if (box.firstChild && kind !== "none" && U.state?.view) anim(box.firstChild, [{ transform: "translateY(8px)", opacity: 0 }, { transform: "none", opacity: 1 }], 180)
  }
  const compiler = (message, line) => `<b class="t-bad">error</b>: ${U.esc(message)}\n  <span class="quiet">--&gt; main.rs:${line}</span>`
  const say = (id, text) => { $(`${id} .strip .say`).textContent = text }
  /** Moves the one filled button: to the work, or to the way on. */
  const lead = (id, onward) => {
    const main = $(`${id} .strip .btn-main, ${id} .strip .js-check, ${id} .strip .js-q`)
    main?.classList.toggle("btn-main", !onward)
    $(`${id} .foot .js-next`).classList.toggle("btn-main", onward)
    $(`${id} .js-strip`).classList.toggle("is-quiet", onward)
    $(`${id} .foot`).classList.toggle("is-done", onward)
    $(`${id} .js-state`).innerHTML = onward ? st("done", "Done") : st("now", "In progress")
    $(`${id} .js-more`).textContent = onward ? ", done" : ""
  }
  /** Green spreads from the button that was pressed into the bar that leads on. */
  const spread = async (id, from) => {
    const bar = $(`${id} .foot`), cv = $(".wash", bar), b = from.getBoundingClientRect(), r = bar.getBoundingClientRect()
    await wave(cv, "--done", [Math.max(0, Math.min(1, (b.left + b.width / 2 - r.left) / r.width)), 0], 480)
    wipe(cv)
  }
  const tidy = () => {
    U.checks.forEach((_, i) => setCheck(i, "todo"))
    $(".js-tally").textContent = "4 checks"
    say("#f5", "")
    wipe($("#f5 .wash"))
    lead("#f5", false)
    $(".js-check").classList.remove("is-down")
    seg5.fresh = -1
    seg5.draw()
  }
  const drawAll = () => { for (const c of cloths) if (c.cv.isConnected) c.draw() }

  const finish = () => {
    if (graded !== true || U.state.q < 2) return U.toast("Answer the three questions first. You can also come back later.")
    U.state.finished = true
    count()
    const el = document.createElement("div")
    el.id = "fin"
    el.innerHTML = `<canvas aria-hidden="true"></canvas><div class="words"><p class="kind"><span>Lesson 3 of 45</span>${st("done", "Done, 6 of 6 steps")}</p><h1 tabindex="-1">Lesson finished</h1><section class="group"><h2>You can now</h2><ul>${U.objectives.map((o) => `<li>${st("done", o)}</li>`).join("")}</ul></section><section class="group"><h2>Up next</h2><p><b>Blocks, if and match</b>, a lesson of 22 minutes</p><div class="go2"><button class="btn btn-main" data-act="leave">Start next lesson${U.icon("right")}</button><button class="btn" data-act="leave">Back to the course</button></div></section></div>`
    document.body.append(el)
    $(".btn-main", el).focus({ preventScroll: true })
    U.say("Lesson 3 finished")
    anim(el, [{ clipPath: "inset(0 0 0 100%)" }, { clipPath: "inset(0)" }], { duration: 300, easing: "cubic-bezier(.7,0,.15,1)" })
    $$("h1,.group", el).forEach((x, i) => anim(x, slide(60), { duration: 320, delay: 200 + i * 70 }))
    sew($("canvas", el))
  }
  /** The mark is stitched, and the run triangle arrives on its own thread. */
  const sew = (cv) => {
    const N = 40, probe = document.createElement("canvas").getContext("2d")
    const pick = (d) => { const path = new Path2D(d), list = []; for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x += 1) if (probe.isPointInPath(path, ((x + 0.5) * 18) / N, ((y + 0.5) * 18) / N)) list.push([x, y]); return list }
    const bowl = pick("M2 2h3.8v7.5a3 3 0 0 0 4.67 2.49L14.98 8.96A6.5 6.5 0 1 1 2 9.5z"), tri = pick("M11 2l6.4 4.3-6.4 4.3z")
    const draw = (ms) => {
      const view = fit(cv)
      if (!view) return false
      const { g, w, h } = view, size = Math.min(w * 0.6, h * 0.62, 620), s = size / N, x0 = (w - size) / 2, y0 = (h - size) / 2, ink = tone("--on-field"), green = tone("--sewn-on-done")
      for (const [x, y] of bowl) cross(g, x0 + x * s, y0 + y * s, s, ink, (ms - (x + (N - y)) * 4) / 90)
      const k = Math.max(0, Math.min(1, (ms - 330) / 420)), off = (1 - back(k)) * -(x0 + size * 0.7), ty = y0 + (6.3 / 18) * size
      if (k > 0 && k < 1) { g.strokeStyle = green; g.lineWidth = 3; g.beginPath(); g.moveTo(0, ty); g.lineTo(x0 + (11 / 18) * size + off, ty); g.stroke() }
      if (k > 0) for (const [x, y] of tri) cross(g, x0 + x * s + off, y0 + y * s, s, green)
      return ms < 800
    }
    cloths.push({ cv, draw: () => draw(1e6) })
    play(cv, draw)
  }

  const resizable = (id) => {
    const box = $(id), side = $(".split-side", box), work = $(".work", box)
    U.split(side, { box, name: "--w1", min: () => 320, max: (n) => n * 0.6, base: () => $(".read", box).offsetWidth })
    if (!work) return
    U.split($(".split-low", work), { box: work, axis: "y", from: "end", name: "--h-out", min: () => 96, max: (n) => n * 0.6, base: () => $(".out-pane", work).offsetHeight })
    U.split($(".split-wide", work), { box: work, from: "end", name: "--w2", min: () => 240, max: (n) => n * 0.6, base: () => $(".out-pane", work).offsetWidth })
  }
  const showModule = (n) => {
    const mod = $(`.mod[data-n="${n}"]`), b = $("h3 button", mod)
    if (b.getAttribute("aria-expanded") === "false") api.acts.fold(b)
    mod.scrollIntoView({ block: "start", behavior: U.calm() ? "auto" : "smooth" })
    b.focus({ preventScroll: true })
    mark(n)
  }
  const mark = (n) => { for (const b of $$(".toc button")) if (+b.dataset.n === +n) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current") }

  /** A thread from the sentence to the place in the code it talks about. */
  const thread = () => {
    const path = $("#yarn path")
    const pull = (e) => {
      const b = e.target.closest?.("[data-find]"), box = $("#yarn").getBoundingClientRect()
      if (!b || !box.width) return
      requestAnimationFrame(() => {
        const lens = $("#ed0 .lens.is-on")
        if (!lens) return path.removeAttribute("d")
        const at = (n) => parseFloat(getComputedStyle(lens).getPropertyValue(n)), l = at("--l"), c = at("--c")
        const ruler = document.createElement("span")
        ruler.className = "ruler"
        ruler.textContent = "0".repeat(20)
        $("#ed0").append(ruler)
        const ch = ruler.getBoundingClientRect().width / 20
        ruler.remove()
        const tx = $$("#ed0 .ed-tx")[l].getBoundingClientRect(), row = $$("#ed0 .ed-ln")[l].getBoundingClientRect(), from = b.getBoundingClientRect()
        const x1 = from.right - box.left, y1 = from.top + from.height / 2 - box.top, x2 = tx.left + c * ch - box.left - 3, y2 = row.top + row.height / 2 - box.top
        const bend = Math.max(40, (x2 - x1) * 0.6)
        path.setAttribute("d", `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`)
        const len = path.getTotalLength()
        anim(path, [{ strokeDasharray: `0 ${len}` }, { strokeDasharray: `${len} 0` }], 240)
      })
    }
    const list = $(".parts")
    for (const t of ["pointerover", "focusin"]) list.addEventListener(t, pull)
    for (const t of ["pointerleave", "focusout"]) list.addEventListener(t, () => path.removeAttribute("d"))
  }

  let seg5, seg6
  const api = {
    get editor() { return editor },
    mount() {
      $("#app").innerHTML = `<div data-view="home">${home()}</div><div data-view="course">${course()}</div><div data-view="explainer">${explainer()}</div><div data-view="exercise">${exercise()}</div><div data-view="quiz">${quiz()}</div>${U.dialogs()}`
      $(".js-checks").innerHTML = U.checks.map((_, i) => `<li class="chk" data-i="${i}"></li>`).join("")
      U.checks.forEach((_, i) => setCheck(i, "todo"))
      editor = U.makeEditor($("#ed"), {
        at: U.attemptAt,
        onMode: (s) => {
          $(".js-mode").textContent = !s.vim ? "" : s.mode === "command" ? `:${s.cmd}` : `-- ${s.mode.toUpperCase()} --`
          $(".js-vmsg").textContent = s.message || s.pending || ""
          $(".js-pos").textContent = `Line ${s.line}, column ${s.col}`
        },
        onEdit: () => api.edited(),
      })
      hello = U.makeEditor($("#ed0"), { code: U.hello, first: 1, fold: false, at: 26, onEdit: () => { out("none", "", $("#out0")); say("#f1", "") } })
      U.lens($(".parts"), $("#ed0"))
      thread()
      out("none", "")
      out("ok", "Hello 🌍!", $("#out0"))
      const lesson = (now) => () => [0, 1, 2, 3, 4, 5].map((i) => [7, i < 4 || (i === 4 && U.state.solved) || (i === 5 && U.state.finished) ? "done" : i === now ? "now" : "todo"])
      seg5 = stitches($("#f5 .segs"), lesson(4))
      seg6 = stitches($("#f6 .segs"), () => lesson(5)().map((p, i) => (i === 5 && graded === true && U.state.q === 2 ? [7, "done"] : p)))
      stitches($("#f1 .segs"), () => [0, 1, 2, 3, 4, 5].map(() => [7, "done"]))
      stitches($(".js-home-segs"), lesson(4))
      stitches($(".js-course-segs"), () => { const n = Math.round((U.done() / U.totalSteps) * 90); return [[n, "done"], [1, "now"], [89 - n, "todo"]] }, { gap: 0 })
      drawQuiz()
      resizable(".ex")
      resizable(".xp")
      mark(1)
      addEventListener("resize", () => requestAnimationFrame(drawAll))
      addEventListener("scroll", () => {
        if (U.state.view !== "course") return
        const seen = $$(".mod").filter((m) => m.getBoundingClientRect().top < innerHeight * 0.4).at(-1)
        mark(seen?.dataset.n ?? 1)
      }, { passive: true })
      document.addEventListener("click", (e) => {
        const box = e.target.closest("[data-act=credits]")?.closest(".cred")
        if (box) setTimeout(() => box.scrollIntoView({ block: "nearest", behavior: U.calm() ? "auto" : "smooth" }), 220)
      })
      document.addEventListener("keydown", (e) => {
        if (U.state.view !== "quiz" || e.ctrlKey || e.metaKey || e.altKey || $("dialog[open]") || $(".me.is-open") || $("#fin")) return
        const i = "abcd".indexOf(e.key.toLowerCase()), opt = i >= 0 && $$(".opt")[i]
        if (opt) { opt.focus(); opt.click() }
        const on = e.target.closest(".opt")
        if (on && ["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); const all = $$(".opt"), to = all[(all.indexOf(on) + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]; to.focus(); to.click() }
        if (e.key === "Enter" && !e.target.closest(".strip,.top,.foot,.cred")) { e.preventDefault(); $("#f6 .btn-main").click() }
      })
    },
    themed() { drawAll(); requestAnimationFrame(drawAll) },
    edited() { U.stop(); if ($$(".chk").some((r) => r.dataset.is !== "todo") || $(".js-check").classList.contains("is-down") || $("#f5 .strip .say").textContent) tidy() },
    vimmed() {},
    canGoOn: () => $("#f5 .js-next").classList.contains("btn-main"),
    enter(view) {
      const open = $(".me.is-open")
      if (open) U.act("profile", $("button", open))
      count()
      drawAll()
      document.fonts.ready.then(() => requestAnimationFrame(drawAll))
      if (view === "exercise") setTimeout(() => { if (!narrow() && !$("dialog[open]")) editor.area.focus({ preventScroll: true }) }, 30)
      if (view === "quiz" && graded === null) { drawQuiz(); lead("#f6", U.state.finished) }
    },
    hint(n) {
      const h = $(`.hint[data-n="${n}"]`)
      h.setAttribute("aria-hidden", "false")
      const b = $(".js-hint")
      if (n >= 2) b.hidden = true
      else b.textContent = "Show hint 2 of 2"
      anim(h, [{ transform: "translateY(-8px)", opacity: 0 }, { transform: "none", opacity: 1 }], 200)
      $(".helps").scrollIntoView({ block: "nearest", behavior: U.calm() ? "auto" : "smooth" })
    },
    async run() {
      U.stop()
      if (U.state.view === "explainer") return api.acts.run0()
      out("busy")
      await U.sleep(340)
      const r = U.grade(editor.code)
      if (r.compile) return api.broken(r.compile)
      out(r.panicked ? "panic" : "ok", U.esc(r.printed))
      U.say(r.printed)
      if (narrow()) $("#f5 .out-pane").scrollIntoView({ block: "center", behavior: U.calm() ? "auto" : "smooth" })
    },
    broken(c) { tidy(); out("error", compiler(c.message, c.line + 21)); editor.diag(c.line, U.esc(c.message)); say("#f5", `Does not compile. Look at line ${c.line + 21}.`) },
    async check() {
      const btn = $(".js-check")
      tidy()
      editor.diag()
      await U.check(editor.code, {
        gap: 40,
        compiling: () => { btn.classList.add("is-down"); out("busy"); say("#f5", "Checking"); $(".js-tally").textContent = "Running"; $(".results").scrollIntoView({ block: narrow() ? "center" : "nearest", behavior: U.calm() ? "auto" : "smooth" }) },
        each: async (i, r, live) => {
          if (i === 0) { const g = U.grade(editor.code); out(g.panicked ? "panic" : "ok", U.esc(g.printed)) }
          setCheck(i, "busy")
          await U.sleep(80)
          if (!live()) return
          setCheck(i, r.ok ? "done" : "miss", r)
          sewRow($$(".chk")[i], r.ok)
          await U.sleep(r.ok ? 130 : 170)
        },
        broken: (c) => api.broken(c),
        done: async (rep) => {
          btn.classList.remove("is-down")
          $(".js-tally").textContent = `${rep.passed} of 4 passed`
          if (rep.passed === 4) {
            U.state.solved = true
            count()
            say("#f5", "All 4 checks passed.")
            U.say("All checks passed")
            seg5.sew(4)
            lead("#f5", true)
            $("#f5 .foot").classList.add("is-turning")
            await spread("#f5", btn)
            $("#f5 .foot").classList.remove("is-turning")
            return
          }
          const li = $$(".chk")[rep.first], r = rep.results[rep.first]
          openWhy(li, true)
          const small = rep.results[2].ok ? r : rep.results[2]
          if (small.label) editor.diag(rep.line, `${small.label} should be ${small.expected}, this gives ${U.esc(small.got)}`)
          if (!narrow()) editor.lineEl(rep.line)?.scrollIntoView({ block: "nearest" })
          li.scrollIntoView({ block: "nearest", behavior: U.calm() ? "auto" : "smooth" })
          say("#f5", `${rep.passed} of 4 checks passed. Look at line ${rep.line + 21}.`)
          U.say(`${rep.passed} of 4 checks passed`)
        },
      })
    },
    next() { U.go("quiz", "step") },
    reset() { editor.set(U.attempt, U.attemptAt); tidy(); out("none", ""); for (const h of $$(".hint")) h.setAttribute("aria-hidden", "true"); $(".js-hint").hidden = false; $(".js-hint").textContent = "Show hint 1 of 2"; $("#fin")?.remove(); drawQuiz(); lead("#f6", false); count(); drawAll() },
    acts: {
      finish,
      other2: () => U.toast("Only step 1 of this lesson is built in this prototype."),
      why: (el) => openWhy(el.closest(".chk"), el.getAttribute("aria-expanded") === "false"),
      fold(el) {
        const on = el.getAttribute("aria-expanded") === "false", list = $(`#${el.getAttribute("aria-controls")}`)
        el.setAttribute("aria-expanded", on)
        list.hidden = !on
        if (on) anim(list, [{ transform: "translateY(-10px)", opacity: 0 }, { transform: "none", opacity: 1 }], 200)
      },
      module(el) { const n = el.dataset.n; if (U.state.view === "course") showModule(n); else Promise.resolve(U.go("course")).then(() => showModule(n)) },
      async run0() {
        const box = $("#out0")
        out("busy", "", box)
        await U.sleep(300)
        const r = U.printed(hello.code)
        if (r.error) { hello.diag(r.line, U.esc(r.error)); out("error", compiler(r.error, r.line + 1), box) } else { hello.diag(); out("ok", U.esc(r.text), box) }
      },
      pick(el) {
        if (graded === true) return
        graded = null
        picked = +el.dataset.i
        for (const o of $$(".opt")) { const on = o === el; o.setAttribute("aria-checked", on); o.classList.remove("is-wrong"); $(".say", o).innerHTML = ""; $(".mark", o).innerHTML = on ? st("now", "Chosen") : "" }
        say("#f6", "")
      },
      async answer(btn) {
        if (picked < 0) { $(".opt").focus(); return say("#f6", "Choose an answer first.") }
        const q = U.quiz[U.state.q], el = $$(".opt")[picked], right = picked === q.answer
        graded = right
        el.classList.add(right ? "is-right" : "is-wrong")
        $(".mark", el).innerHTML = right ? st("done", "Right") : st("miss", "Not right")
        $(".say", el).innerHTML = right ? q.explanation : q.feedback[picked]
        U.say(right ? "Right" : "Not right")
        anim($(".say", el), [{ transform: "translateY(-6px)", opacity: 0 }, { transform: "none", opacity: 1 }], 200)
        el.scrollIntoView({ block: "nearest" })
        if (!right) { say("#f6", "Choose another answer."); if (!U.calm()) drop(el, $(".key", el)); return }
        if (U.state.q < 2) { btn.innerHTML = `Next question ${kbd("↵")}`; btn.dataset.act = "onward"; return say("#f6", "") }
        say("#f6", "All 3 questions answered.")
        btn.innerHTML = "Answered"
        btn.disabled = true
        lead("#f6", true)
        seg6.sew(5)
        $("#f6 .foot").classList.add("is-turning")
        await spread("#f6", btn)
        $("#f6 .foot").classList.remove("is-turning")
      },
      onward() { U.state.q += 1; drawQuiz(true); if (narrow()) scrollTo(0, 0) },
      leave() { $("#fin").remove(); U.go("course") },
    },
  }
  /** A check that passes is sewn along its row. One that fails loses its stitches: they drop. */
  const sewRow = (li, ok) => {
    const line = $(".sewn", li)
    if (ok) return anim(line, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], { duration: 170, easing: "linear" })
    if (!U.calm()) drop(li, li)
  }
  const drop = (host, from) => {
    const a = host.getBoundingClientRect(), b = from.getBoundingClientRect()
    for (let i = 0; i < 9; i += 1) {
      const bit = document.createElement("i")
      bit.className = "bit"
      bit.style.left = `${b.left - a.left + i * 13}px`
      bit.style.top = `${b.bottom - a.top - 3}px`
      host.append(bit)
      const spin = ((i * 67) % 200) - 100
      bit.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${((i * 29) % 30) - 15}px,-10px) rotate(${spin / 3}deg)`, opacity: 1, offset: 0.25 }, { transform: `translate(${((i * 29) % 50) - 25}px,56px) rotate(${spin}deg)`, opacity: 0 }], { duration: 480, delay: i * 14, easing: "cubic-bezier(.4,0,.9,.6)", fill: "backwards" }).finished.then(() => bit.remove(), () => bit.remove())
    }
  }
  return api
})()
U.boot(D)
